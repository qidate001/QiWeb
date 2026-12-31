// lazy-images.js - 共享图片懒加载（WebP 优先，自动回退原图）
//
// 用法：<img class="lazy-image" data-base="data/gta5/images/xxx.png"
//              data-mode="thumb" loading="lazy" decoding="async">
//   data-mode="thumb" 加载顺序：images/thumbs/xxx.webp -> images/xxx.webp -> 原图
//   data-mode="full"  加载顺序：images/xxx.webp -> 原图
// 缩略图/大图由 gta/tools/optimize-images.py 预先生成，不需要修改 JSON 文件名。
(function () {
  'use strict';

  var IMAGE_EXT = /\.(png|jpe?g)$/i;
  // 1x1 透明 GIF：占位用，避免真实图片还没开始加载时出现浏览器的破图图标。
  var PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

  function toWebp(url) {
    return IMAGE_EXT.test(url) ? url.replace(IMAGE_EXT, '.webp') : url;
  }

  // 返回按优先级排列的候选地址，最后一个一定是原图。
  function buildChain(base, mode) {
    if (!base) return [];
    var full = toWebp(base);
    var slash = base.lastIndexOf('/');
    var dir = slash >= 0 ? base.slice(0, slash + 1) : '';
    var file = full.slice(slash + 1);
    var chain = [];
    if (mode === 'thumb') chain.push(dir + 'thumbs/' + file);
    chain.push(full, base);
    return chain.filter(function (url, index) {
      return url && chain.indexOf(url) === index;
    });
  }

  function load(img) {
    var chain = (img.dataset.lazyChain || '').split('|').filter(Boolean);
    img.dataset.lazyChain = '';
    if (!chain.length) return;

    var index = 0;
    function tryNext() {
      if (index >= chain.length) {
        img.classList.add('is-error');
        img.style.display = 'none';
        return;
      }
      img.src = chain[index++];
    }

    img.addEventListener('load', function () {
      img.classList.add('is-loaded');
    });
    img.addEventListener('error', tryNext);
    tryNext();
  }

  var observer = null;

  function getObserver() {
    if (!observer) {
      // 提前 300px 开始加载，滚动时基本看不到空白。
      observer = new IntersectionObserver(function (entries, obs) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          obs.unobserve(entry.target);
          load(entry.target);
        });
      }, { rootMargin: '300px 0px' });
    }
    return observer;
  }

  function observe(img) {
    if (!img || img.dataset.lazyBound) return;
    img.dataset.lazyBound = '1';

    var base = img.dataset.base || img.dataset.src;
    var mode = img.dataset.mode || 'full';
    var chain = buildChain(base, mode);
    if (!chain.length) return;
    if (!img.getAttribute('src')) img.src = PLACEHOLDER;
    img.dataset.lazyChain = chain.join('|');

    if ('IntersectionObserver' in window) {
      getObserver().observe(img);
    } else {
      load(img);
    }
  }

  function observeAll(root) {
    var scope = root || document;
    scope.querySelectorAll('img.lazy-image[data-base], img.lazy-image[data-src]')
      .forEach(observe);
  }

  window.LazyImages = {
    buildChain: buildChain,
    observe: observe,
    observeAll: observeAll,
    load: load
  };
})();
