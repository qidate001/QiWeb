const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PORT = 4867;
const BASE_DIR = __dirname;
const REPO_ROOT = path.join(BASE_DIR, '..');
const ORIGINALS_ROOT = path.join(REPO_ROOT, 'gta-originals');
const SOURCE_EXTS = ['.png', '.jpg', '.jpeg'];
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const PYTHON = process.env.PYTHON || 'python';

// 所有版本列表
const VERSIONS = ['gta5', 'gta5ol'];

function sendJson(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
}

// 图片名称只保留文件名部分，并去掉扩展名；返回空字符串表示不合法。
function sanitizeBaseName(raw) {
    let base = String(raw || '').trim();
    base = base.replace(/\.(png|jpe?g)$/i, '');
    base = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
    base = base.replace(/\s+/g, ' ').replace(/^\.+/, '').replace(/\.+$/, '').trim();
    if (!base) return '';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) base = '_' + base;
    return base.slice(0, 120);
}

// 根据文件头判断真实类型，不信任客户端传来的扩展名。
function detectImageExt(buffer) {
    if (
        buffer.length >= 8 &&
        buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
        buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
    ) return '.png';
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return '.jpg';
    }
    return null;
}

// 串行执行图片优化脚本，避免并发上传时同时写同名 WebP。
let optimizeQueue = Promise.resolve();
function runOptimizer(extraArgs) {
    return new Promise((resolve, reject) => {
        const script = path.join(BASE_DIR, 'tools', 'optimize-images.py');
        execFile(
            PYTHON,
            [script, ...extraArgs],
            { cwd: REPO_ROOT, windowsHide: true, timeout: 180000, maxBuffer: 4 * 1024 * 1024 },
            (err, stdout, stderr) => {
                if (err) {
                    err.stdout = stdout;
                    err.stderr = stderr;
                    reject(err);
                } else {
                    resolve(stdout);
                }
            }
        );
    });
}

function enqueueOptimizer(extraArgs = []) {
    const run = optimizeQueue.then(
        () => runOptimizer(extraArgs),
        () => runOptimizer(extraArgs)
    );
    optimizeQueue = run.catch(() => {});
    return run;
}

const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host}`);
    const pathname = urlObj.pathname;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    // 获取列表（按 index.json 顺序）
    if (pathname === '/api/list' && req.method === 'GET') {
        const version = urlObj.searchParams.get('version') || 'gta5';
        const dataDir = path.join(BASE_DIR, 'data', version);
        const detailsDir = path.join(dataDir, 'details');
        const indexFile = path.join(dataDir, 'index.json');

        try {
            let orderedIds = [];
            // 1. 尝试从 index.json 读取顺序
            if (fs.existsSync(indexFile)) {
                const indexData = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
                orderedIds = indexData.map(item => item.id);
                console.log(`📋 从 index.json 读取顺序: ${orderedIds.length} 辆`);
            }

            // 2. 读取所有详情文件
            const vehicles = [];
            if (fs.existsSync(detailsDir)) {
                const files = fs.readdirSync(detailsDir);
                
                // 如果 index.json 存在，按 index 顺序加载
                if (orderedIds.length > 0) {
                    // 按 index 顺序遍历
                    orderedIds.forEach(id => {
                        const file = files.find(f => f === `${id}.json`);
                        if (file) {
                            try {
                                const content = fs.readFileSync(path.join(detailsDir, file), 'utf8');
                                vehicles.push(JSON.parse(content));
                            } catch (e) {
                                console.warn('读取文件失败:', file);
                            }
                        }
                    });
                    
                    // 补充 index 中没有但实际存在的文件（放在后面）
                    files.forEach(file => {
                        if (file.endsWith('.json')) {
                            const id = file.replace('.json', '');
                            if (!orderedIds.includes(id)) {
                                try {
                                    const content = fs.readFileSync(path.join(detailsDir, file), 'utf8');
                                    vehicles.push(JSON.parse(content));
                                } catch (e) {
                                    console.warn('读取文件失败:', file);
                                }
                            }
                        }
                    });
                } else {
                    // 没有 index.json，按文件名排序
                    files.sort();
                    files.forEach(file => {
                        if (file.endsWith('.json')) {
                            try {
                                const content = fs.readFileSync(path.join(detailsDir, file), 'utf8');
                                vehicles.push(JSON.parse(content));
                            } catch (e) {
                                console.warn('读取文件失败:', file);
                            }
                        }
                    });
                }
            }

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ vehicles }));
        } catch (err) {
            console.error('/api/list 错误:', err);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ vehicles: [] }));
        }
        return;
    }

    // 加载数据（老接口）
    if (pathname === '/api/load' && req.method === 'GET') {
        const version = urlObj.searchParams.get('version') || 'gta5';
        const dataDir = path.join(BASE_DIR, 'data', version);
        
        try {
            const raw = fs.readFileSync(path.join(dataDir, 'vehicles.json'), 'utf8');
            const data = JSON.parse(raw);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(data));
        } catch (err) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ vehicles: [] }));
        }
        return;
    }

    // 保存数据
    if (pathname === '/api/save' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const parsed = JSON.parse(body);
                const { vehicles, version = 'gta5' } = parsed;
                
                if (!Array.isArray(vehicles)) throw new Error('数据格式错误');

                const dataDir = path.join(BASE_DIR, 'data', version);
                const detailsDir = path.join(dataDir, 'details');
                const imagesDir = path.join(dataDir, 'images');
                
                if (!fs.existsSync(detailsDir)) {
                    fs.mkdirSync(detailsDir, { recursive: true });
                }
                if (!fs.existsSync(imagesDir)) {
                    fs.mkdirSync(imagesDir, { recursive: true });
                }

                // 写入 details/*.json（保持顺序，按数组顺序保存）
                vehicles.forEach(v => {
                    fs.writeFileSync(
                        path.join(detailsDir, `${v.id}.json`),
                        JSON.stringify(v, null, 2),
                        'utf8'
                    );
                });

                // 生成 index.json（按传入顺序）
                const index = vehicles.map(v => ({
                    id: v.id,
                    name: v.name,
                    category: v.category,
                    difficulty: v.difficulty,
                    description: v.description,
                    update_date: v.update_date,
                    bilibiliVideo: v.bilibiliVideo || '',
                    coverImage: v.variants?.[0]?.image || null,
                    variantsCount: v.variants?.length || 0
                }));
                fs.writeFileSync(
                    path.join(dataDir, 'index.json'),
                    JSON.stringify(index, null, 2),
                    'utf8'
                );

                // 清理冗余文件（不在 vehicles 列表中的）
                const existingFiles = fs.readdirSync(detailsDir);
                const currentIds = new Set(vehicles.map(v => `${v.id}.json`));
                let cleaned = 0;
                existingFiles.forEach(file => {
                    if (!currentIds.has(file) && file.endsWith('.json')) {
                        fs.unlinkSync(path.join(detailsDir, file));
                        cleaned++;
                    }
                });

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    message: `✅ 成功保存 ${vehicles.length} 辆载具 (${version})${cleaned ? `，清理 ${cleaned} 个冗余文件` : ''}`
                }));
            } catch (err) {
                console.error('/api/save 错误:', err);
                res.writeHead(500);
                res.end(JSON.stringify({ success: false, message: err.message }));
            }
        });
        return;
    }

    // 上传原图：保存到 gta-originals/<version>/，再调用优化脚本生成 WebP
    if (pathname === '/api/upload-image' && req.method === 'POST') {
        const version = urlObj.searchParams.get('version') || '';
        const base = sanitizeBaseName(urlObj.searchParams.get('name') || '');
        const overwrite = urlObj.searchParams.get('overwrite') === '1';
        const kind = urlObj.searchParams.get('kind') === 'route' ? 'route' : 'image';

        if (!VERSIONS.includes(version)) {
            sendJson(res, 400, { success: false, message: '无效的版本' });
            return;
        }
        if (!base) {
            sendJson(res, 400, { success: false, message: '请填写有效的图片名称' });
            return;
        }

        const contentLength = parseInt(req.headers['content-length'] || '0', 10);
        if (contentLength > MAX_UPLOAD_BYTES) {
            sendJson(res, 413, { success: false, message: '图片太大，单张不能超过 50MB' });
            req.resume();
            return;
        }

        const chunks = [];
        let size = 0;
        let tooLarge = false;
        req.on('data', chunk => {
            if (tooLarge) return;
            size += chunk.length;
            if (size > MAX_UPLOAD_BYTES) {
                tooLarge = true;
                sendJson(res, 413, { success: false, message: '图片太大，单张不能超过 50MB' });
                req.resume();
                return;
            }
            chunks.push(chunk);
        });
        req.on('error', err => {
            console.error('上传图片读取失败:', err);
            if (!res.headersSent) sendJson(res, 500, { success: false, message: '读取上传内容失败' });
        });
        req.on('end', () => {
            if (tooLarge) return;

            const buffer = Buffer.concat(chunks);
            const ext = detectImageExt(buffer);
            if (!ext) {
                sendJson(res, 400, { success: false, message: '只支持 PNG / JPG 原图' });
                return;
            }

            const originalsDir = path.join(ORIGINALS_ROOT, version);
            fs.mkdirSync(originalsDir, { recursive: true });

            let existing = [];
            try {
                existing = fs.readdirSync(originalsDir).filter(file => {
                    const e = path.extname(file).toLowerCase();
                    return SOURCE_EXTS.includes(e) &&
                        path.basename(file, path.extname(file)) === base;
                });
            } catch (err) {
                sendJson(res, 500, { success: false, message: '读取原图目录失败: ' + err.message });
                return;
            }

            if (existing.length > 0 && !overwrite) {
                sendJson(res, 409, {
                    success: false,
                    code: 'exists',
                    existing: existing[0],
                    message: `同名原图已存在：${existing[0]}`
                });
                return;
            }

            const fileName = base + ext;
            const target = path.resolve(originalsDir, fileName);
            const safeRoot = path.resolve(originalsDir) + path.sep;
            if (!target.startsWith(safeRoot)) {
                sendJson(res, 400, { success: false, message: '图片名称不合法' });
                return;
            }

            try {
                for (const file of existing) {
                    const oldPath = path.resolve(originalsDir, file);
                    if (oldPath.startsWith(safeRoot) && fs.existsSync(oldPath)) {
                        fs.unlinkSync(oldPath);
                    }
                }
                const tmp = target + '.uploading';
                fs.writeFileSync(tmp, buffer);
                fs.renameSync(tmp, target);
            } catch (err) {
                console.error('保存原图失败:', err);
                sendJson(res, 500, { success: false, message: '保存原图失败: ' + err.message });
                return;
            }

            (async () => {
                try {
                    const args = kind === 'route' ? ['--route-name', fileName] : [];
                    await enqueueOptimizer(args);
                    sendJson(res, 200, {
                        success: true,
                        version,
                        image: fileName,
                        original: `gta-originals/${version}/${fileName}`,
                        webp: `data/${version}/images/${base}.webp`,
                        thumb: `data/${version}/images/thumbs/${base}.webp`,
                        message: `原图已保存到 gta-originals/${version}/${fileName}，WebP 已生成`
                    });
                } catch (err) {
                    const detail = ((err.stderr || '') + ' ' + (err.message || ''))
                        .trim().replace(/\s+/g, ' ').slice(-300);
                    sendJson(res, 500, {
                        success: false,
                        originalSaved: true,
                        version,
                        image: fileName,
                        message: `原图已保存，但 WebP 生成失败：${detail || '请检查 Python/Pillow 是否可用'}`
                    });
                }
            })();
        });
        return;
    }

    // 后台预览图片：统一返回缩略 WebP（找不到缩略图时回退到大图）
    if (pathname === '/api/image' && req.method === 'GET') {
        const version = urlObj.searchParams.get('version') || '';
        const base = sanitizeBaseName(urlObj.searchParams.get('name') || '');
        if (!VERSIONS.includes(version) || !base) {
            res.writeHead(404);
            res.end('Not Found');
            return;
        }
        const imagesDir = path.join(BASE_DIR, 'data', version, 'images');
        const candidates = [
            path.join(imagesDir, 'thumbs', base + '.webp'),
            path.join(imagesDir, base + '.webp')
        ];
        const target = candidates.find(file => fs.existsSync(file));
        if (!target) {
            res.writeHead(404);
            res.end('Not Found');
            return;
        }
        res.writeHead(200, {
            'Content-Type': 'image/webp',
            'Cache-Control': 'no-store'
        });
        fs.createReadStream(target).pipe(res);
        return;
    }

    // 提供 admin.html
    if (pathname === '/' || pathname === '/admin.html') {
        const filePath = path.join(BASE_DIR, 'admin.html');
        fs.readFile(filePath, 'utf8', (err, data) => {
            if (err) { res.writeHead(404); res.end('admin.html not found'); return; }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(data);
        });
        return;
    }

    // 在 admin-server.js 中添加 /api/list 接口
    if (pathname === '/api/list' && req.method === 'GET') {
        const version = urlObj.searchParams.get('version') || 'gta5';
        const detailsDir = path.join(BASE_DIR, 'data', version, 'details');
        
        try {
            const files = fs.readdirSync(detailsDir);
            const vehicles = [];
            for (const file of files) {
                if (file.endsWith('.json')) {
                    try {
                        const content = fs.readFileSync(path.join(detailsDir, file), 'utf8');
                        vehicles.push(JSON.parse(content));
                    } catch (e) {
                        console.warn('读取文件失败:', file);
                    }
                }
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ vehicles }));
        } catch (err) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ vehicles: [] }));
        }
        return;
    }

    
    res.writeHead(404);
    res.end('Not Found');
});

server.listen(PORT, () => {
    console.log(`\n🚀 本地管理服务器已启动！`);
    console.log(`📂 项目目录: ${BASE_DIR}`);
    console.log(`🌐 访问地址: http://localhost:${PORT}`);
    console.log(`📋 支持版本: ${VERSIONS.join(', ')}`);
    console.log(`\n💡 请保持此终端运行，关闭即停止。\n`);
});
