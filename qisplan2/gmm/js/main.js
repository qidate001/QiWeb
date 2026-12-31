(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  /* ---------- 工具 ---------- */
  function toPascal(s) {
    return s.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  }
  function getChecked(container) {
    return [...container.querySelectorAll('input[type="checkbox"]:checked')].map(i => i.value);
  }

  /* ---------- 侵蚀行 ---------- */
  const PARTS = ['GLOBAL','SKIN','HAND','FOOT','HEAD','TORSO','LEGS','EYES','MOUTH'];

  function addCorrosionRow(part, amount) {
    const row = document.createElement('div');
    row.className = 'corrosion-row';

    const sel = document.createElement('select');
    PARTS.forEach(p => {
      const o = document.createElement('option');
      o.value = p; o.textContent = p;
      if (p === part) o.selected = true;
      sel.appendChild(o);
    });

    const inp = document.createElement('input');
    inp.type = 'number'; inp.min = '0'; inp.step = '1'; inp.value = amount;

    const btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = '×';
    btn.addEventListener('click', () => row.remove());

    row.append(sel, inp, btn);
    $('#corrosion-rows').appendChild(row);
  }

  function readCorrosion() {
    return [...$('#corrosion-rows').querySelectorAll('.corrosion-row')].map(row => ({
      part: row.querySelector('select').value,
      amount: parseInt(row.querySelector('input').value) || 0,
    }));
  }

  /* ---------- 状态收集 ---------- */
  function readState() {
    return {
      path: $('#f-path').value.trim(),
      nameZh: $('#f-name-zh').value.trim(),
      nameEn: $('#f-name-en').value.trim(),
      intensity: parseFloat($('#f-intensity').value) || 0,
      revival: parseFloat($('#f-revival').value) || 0,
      minStrength: parseFloat($('#f-min-strength').value),
      icon: $('#f-icon').value.trim(),
      classification: getChecked($('#f-classification')),
      suppressionTargets: getChecked($('#f-suppression-targets')),
      suppUnits: parseInt($('#f-supp-units').value) || 0,
      suppStrength: parseFloat($('#f-supp-strength').value) || 20,
      corrosion: readCorrosion(),
      template: $('#f-template').value,
      damage: $('#f-damage').value.trim(),
      stimAmount: parseFloat($('#f-stim-amount').value) || 0,
      stimTiming: $('#f-stim-timing').value,
      contactRange: parseInt($('#f-contact-range').value) || 3,
      doorMode: $('#f-door-mode').value,
      doorRadius: parseInt($('#f-door-radius').value) || 100,
      perceptionObserver: $('#f-perception-observer').value,
    };
  }

  /* ---------- 校验 ---------- */
  function validate(s) {
    const e = [];
    if (!s.path) e.push('模块路径不能为空');
    else if (!/^[a-z][a-z0-9_]*$/.test(s.path)) e.push('路径必须小写字母开头，仅含小写字母、数字、下划线');
    if (!s.nameZh) e.push('中文名不能为空');
    if (!s.nameEn) e.push('英文名不能为空');
    if (!/^[a-z0-9_.\-]+:[a-z0-9_./\-]+$/.test(s.icon)) e.push('图标纹理必须是 namespace:path 形式');
    if (!/^[A-Z][A-Z0-9_]*$/.test(s.damage)) e.push('伤害类型必须 UPPER_SNAKE_CASE');
    if (s.classification.length === 0) e.push('至少选择一个灵异分类标签');
    if (s.intensity < 0) e.push('初始强度不能为负');
    if (s.revival < 0) e.push('初始复苏不能为负');
    return e;
  }

  /* ---------- GMM 注释头 ---------- */
  function generateHeader(s) {
    const className = toPascal(s.path) + 'Module';
    const fullClass = 'com.qidate.qisplan2.ghost.module.implementation.' + className;
    const payload = {
      schema: 1,
      template: s.template,
      moduleId: 'qisplan2:' + s.path,
      moduleClass: fullClass,
      generatedAt: new Date().toISOString(),
      name: { zh: s.nameZh, en: s.nameEn },
      config: {
        intensity: s.intensity,
        revival: s.revival,
        minStrength: s.minStrength,
        icon: s.icon,
        damage: s.damage,
        classification: s.classification,
        suppressionTargets: s.suppressionTargets,
        suppressionUnits: s.suppUnits,
        suppressionUnitStrength: s.suppStrength,
        corrosion: s.corrosion,
        stimulation: { amount: s.stimAmount, timing: s.stimTiming },
      },
    };
    const lines = JSON.stringify(payload, null, 2)
      .split('\n').map(l => '//   ' + l).join('\n');
    return `// GMM-PROJECT-BEGIN v1\n${lines}\n// GMM-PROJECT-END\n\n`;
  }

  /* ---------- import ---------- */
  function generateImports(s) {
    const base = [
      'import com.qidate.qisplan2.death.ModDamageTypes;',
      'import com.qidate.qisplan2.ghost.module.GhostModule;',
      'import com.qidate.qisplan2.ghost.module.GhostRule;',
      'import com.qidate.qisplan2.ghost.module.GhostRuleContext;',
      'import com.qidate.qisplan2.ghost.module.ability.GhostAbility;',
      'import com.qidate.qisplan2.ghost.module.ability.GhostAbilityContext;',
      'import com.qidate.qisplan2.ghost.module.ability.GhostAbilityStimulation;',
      'import com.qidate.qisplan2.ghost.module.data.GhostModuleInitialData;',
      'import com.qidate.qisplan2.ghost.module.event.GhostEvent;',
      'import com.qidate.qisplan2.ghost.module.influence.GhostInfluenceType;',
      'import com.qidate.qisplan2.ghost.possession.classification.GhostClassification;',
      'import com.qidate.qisplan2.ghost.possession.classification.GhostTag;',
    ];
    if (s.corrosion.length > 0) {
      base.push('import com.qidate.qisplan2.ghost.bearing.SpiritualPart;');
      base.push('import com.qidate.qisplan2.ghost.corrosion.GhostCorrosion;');
    }
    if (s.template === 'contact') {
      base.push(
        'import com.qidate.qisplan2.ghost.module.GhostMedium;',
        'import com.qidate.qisplan2.ghost.module.ability.GhostAbilityInfluence;',
        'import com.qidate.qisplan2.ghost.module.event.TouchEvent;',
        'import net.minecraft.world.entity.LivingEntity;',
      );
    } else if (s.template === 'door') {
      base.push(
        'import com.qidate.qisplan2.ghost.module.GhostMedium;',
        'import com.qidate.qisplan2.ghost.module.GhostModuleContext;',
        'import com.qidate.qisplan2.ghost.module.ability.GhostAbilityInfluence;',
        'import com.qidate.qisplan2.ghost.module.event.DoorChangedEvent;',
        'import net.minecraft.server.level.ServerLevel;',
        'import net.minecraft.world.entity.LivingEntity;',
        'import net.minecraft.world.level.block.DoorBlock;',
        'import net.minecraft.world.phys.Vec3;',
      );
    } else if (s.template === 'perception') {
      base.push(
        'import com.qidate.qisplan2.ghost.module.ability.GhostAbilityInfluence;',
        'import com.qidate.qisplan2.ghost.module.event.EntityPerceivedEvent;',
      );
      base.push(s.perceptionObserver === 'player'
        ? 'import net.minecraft.world.entity.player.Player;'
        : 'import net.minecraft.world.entity.LivingEntity;');
    } else if (s.template === 'destruction') {
      base.push(
        'import com.qidate.qisplan2.ghost.module.ability.GhostAbilityInfluence;',
        'import com.qidate.qisplan2.ghost.module.event.DestructionAttemptEvent;',
        'import net.minecraft.world.entity.LivingEntity;',
      );
    }
    base.push('import java.util.List;', 'import net.minecraft.resources.ResourceLocation;');
    return base.join('\n') + '\n';
  }

  /* ---------- 类体公共部分 ---------- */
  function generateBaseMethods(s) {
    let out = `
    @Override public ResourceLocation getId() { return ID; }

    @Override public GhostModuleInitialData getInitialData() {
        return new GhostModuleInitialData(${s.intensity}, ${s.revival});
    }

    @Override public ResourceLocation iconTexture() { return ICON; }`;

    if (Number.isFinite(s.minStrength) && s.minStrength !== 1 && s.minStrength >= 0) {
      out += `

    @Override public double minimumStrengthRatio() { return ${s.minStrength}D; }`;
    }

    if (s.corrosion.length > 0) {
      const adds = s.corrosion
        .map(c => `.add(SpiritualPart.${c.part}, ${c.amount})`).join('\n                    ');
      out += `

    private static final GhostCorrosion CORROSION =
            GhostCorrosion.builder()
                    ${adds}
                    .build();

    @Override public GhostCorrosion corrosion() { return CORROSION; }`;
    }

    const tags = s.classification.map(t => `GhostTag.${t}`).join(', ');
    out += `

    @Override public GhostClassification classification() {
        return GhostClassification.of(${tags});
    }`;

    if (s.suppUnits > 0) {
      const stags = s.suppressionTargets.length > 0
        ? `GhostClassification.of(${s.suppressionTargets.map(t => 'GhostTag.' + t).join(', ')})`
        : 'GhostClassification.empty()';
      out += `

    @Override public int suppressionUnits() { return ${s.suppUnits}; }

    @Override public double suppressionUnitStrength() { return ${s.suppStrength}D; }

    @Override public GhostClassification suppressionTargets() {
        return ${stags};
    }`;
    }
    return out;
  }

  /* ---------- 模板：接触 ---------- */
  function tplContact(s) {
    return `

    @Override public java.util.List<com.qidate.qisplan2.ghost.module.GhostMedium> getMedia() {
        return List.of(new com.qidate.qisplan2.ghost.module.GhostMedium() {
            @Override public ResourceLocation getId() { return MEDIUM; }
            @Override public boolean allows(GhostAbilityContext c) {
                return contactTarget(c) != null;
            }
        });
    }

    @Override public List<GhostRule> getRules() { return List.of(new ContactRule()); }

    @Override public List<GhostAbility> getIntrinsicAbilities() { return List.of(new ContactAttack()); }

    private static LivingEntity contactTarget(GhostAbilityContext c) {
        if (c.event() instanceof TouchEvent e) {
            LivingEntity t = e.target();
            return t != null && t.isAlive() && !t.level().isClientSide() ? t : null;
        }
        var world = c.getModuleContext().world();
        var t = world.aimedTarget(${s.contactRange});
        return t != null && t.isAlive() && world.touching(t) ? t : null;
    }

    private static final class ContactRule implements GhostRule {
        @Override public ResourceLocation getId() { return RULE; }
        @Override public boolean supports(GhostEvent e) { return e instanceof TouchEvent; }
        @Override public boolean canTrigger(GhostRuleContext c, GhostEvent e) {
            return e instanceof TouchEvent t && t.isBeginning()
                    && t.target().isAlive() && !t.target().level().isClientSide();
        }
        @Override public void onTrigger(GhostRuleContext c, GhostEvent e) {
            LivingEntity target = ((TouchEvent) e).target();
            c.submitAbilityInfluence(ATTACK, e, target.getUUID(),
                    GhostInfluenceType.ATTACK, c.getModuleContext().intensity());
        }
    }

    private static final class ContactAttack implements GhostAbility {
        @Override public ResourceLocation getId() { return ATTACK; }
        @Override public ResourceLocation iconTexture() { return ICON; }
        @Override public GhostAbilityInfluence activeInfluence(GhostAbilityContext c) {
            return GhostAbilityInfluence.of(contactTarget(c),
                    GhostInfluenceType.ATTACK, c.getModuleContext().intensity());
        }
        @Override public GhostAbilityStimulation getStimulation(GhostAbilityContext c) {
            return new GhostAbilityStimulation(${s.stimAmount},
                    GhostAbilityStimulation.Timing.${s.stimTiming});
        }
        @Override public boolean canExecute(GhostAbilityContext c) { return contactTarget(c) != null; }
        @Override public void execute(GhostAbilityContext c) { executeWithResult(c); }
        @Override public boolean executeWithResult(GhostAbilityContext c) {
            LivingEntity target = contactTarget(c);
            if (target == null) return false;
            return c.getModuleContext().world().attack(target,
                    ModDamageTypes.${s.damage}, c.getModuleContext().intensity());
        }
    }`;
  }

  /* ---------- 模板：门 ---------- */
  function tplDoor(s) {
    const isOpen = s.doorMode === 'open';
    return `

    private static final double TRIGGER_RADIUS = ${s.doorRadius}.0D;

    @Override public java.util.List<com.qidate.qisplan2.ghost.module.GhostMedium> getMedia() {
        return List.of(new com.qidate.qisplan2.ghost.module.GhostMedium() {
            @Override public ResourceLocation getId() { return MEDIUM; }
            @Override public boolean allows(GhostAbilityContext c) {
                if (c.event() == null) return true;
                return c.event() instanceof DoorChangedEvent e
                        && isTriggerEvent(e) && isValidDoorEvent(e)
                        && isInRange(c.getModuleContext(), e);
            }
        });
    }

    @Override public List<GhostRule> getRules() { return List.of(new DoorRule()); }

    @Override public List<GhostAbility> getIntrinsicAbilities() { return List.of(new DoorAttack()); }

    private static boolean isTriggerEvent(GhostEvent e) {
        return e instanceof DoorChangedEvent d && d.opening() == ${isOpen};
    }

    private static boolean isValidDoorEvent(DoorChangedEvent e) {
        return e.source().isAlive()
                && e.source().level() instanceof ServerLevel
                && e.doorState().getBlock() instanceof DoorBlock
                && e.doorState().hasProperty(DoorBlock.FACING);
    }

    private static boolean isInRange(GhostModuleContext ctx, DoorChangedEvent e) {
        var w = ctx.world();
        return w.present() && w.sameWorld(e.source().level())
                && w.position().distanceToSqr(Vec3.atCenterOf(e.doorPos()))
                    <= TRIGGER_RADIUS * TRIGGER_RADIUS;
    }

    private static final class DoorRule implements GhostRule {
        @Override public ResourceLocation getId() { return RULE; }
        @Override public boolean supports(GhostEvent e) { return isTriggerEvent(e); }
        @Override public boolean canTrigger(GhostRuleContext c, GhostEvent e) {
            return e instanceof DoorChangedEvent d && isTriggerEvent(e)
                    && isValidDoorEvent(d) && isInRange(c.getModuleContext(), d);
        }
        @Override public void onTrigger(GhostRuleContext c, GhostEvent e) {
            if (!(e instanceof DoorChangedEvent d)) return;
            c.submitAbilityInfluence(ATTACK, e, d.source().getUUID(),
                    GhostInfluenceType.ATTACK, c.getModuleContext().intensity());
        }
    }

    private static final class DoorAttack implements GhostAbility {
        @Override public ResourceLocation getId() { return ATTACK; }
        @Override public ResourceLocation iconTexture() { return ICON; }
        @Override public GhostAbilityStimulation getStimulation(GhostAbilityContext c) {
            return c.source() == GhostAbilityContext.Source.POSSESSION
                    ? new GhostAbilityStimulation(${s.stimAmount},
                        GhostAbilityStimulation.Timing.${s.stimTiming})
                    : GhostAbilityStimulation.none();
        }
        @Override public boolean canExecute(GhostAbilityContext c) {
            return c.event() instanceof DoorChangedEvent e && isTriggerEvent(e)
                    && isValidDoorEvent(e) && isInRange(c.getModuleContext(), e);
        }
        @Override public void execute(GhostAbilityContext c) { executeWithResult(c); }
        @Override public boolean executeWithResult(GhostAbilityContext c) {
            if (!(c.event() instanceof DoorChangedEvent e) || !canExecute(c)) return false;
            return c.getModuleContext().world().attack(e.source(),
                    ModDamageTypes.${s.damage}, c.getModuleContext().intensity());
        }
    }`;
  }

  /* ---------- 模板：感知 ---------- */
  function tplPerception(s) {
    const check = s.perceptionObserver === 'player'
      ? 'p.observer() instanceof Player player'
      : 'p.observer() instanceof LivingEntity player';
    return `

    @Override public List<GhostRule> getRules() { return List.of(new PerceptionRule()); }

    @Override public List<GhostAbility> getIntrinsicAbilities() { return List.of(new AttackAbility()); }

    private static final class PerceptionRule implements GhostRule {
        @Override public ResourceLocation getId() { return RULE; }
        @Override public boolean supports(GhostEvent e) {
            return e instanceof EntityPerceivedEvent p && ${check};
        }
        @Override public boolean canTrigger(GhostRuleContext c, GhostEvent e) { return supports(e); }
        @Override public void onTrigger(GhostRuleContext c, GhostEvent e) {
            if (!(e instanceof EntityPerceivedEvent p) || !(${check})) return;
            c.submitAbilityInfluence(ATTACK, e, player.getUUID(),
                    GhostInfluenceType.ATTACK, c.getModuleContext().intensity());
        }
    }

    private static final class AttackAbility implements GhostAbility {
        @Override public ResourceLocation getId() { return ATTACK; }
        @Override public ResourceLocation iconTexture() { return ICON; }
        @Override public GhostAbilityInfluence activeInfluence(GhostAbilityContext c) {
            var m = c.getModuleContext();
            return GhostAbilityInfluence.of(m.world().aimedTarget(8),
                    GhostInfluenceType.ATTACK, m.intensity());
        }
        @Override public GhostAbilityStimulation getStimulation(GhostAbilityContext c) {
            return new GhostAbilityStimulation(${s.stimAmount},
                    GhostAbilityStimulation.Timing.${s.stimTiming});
        }
        @Override public boolean canExecute(GhostAbilityContext c) {
            if (c.event() == null) {
                var w = c.getModuleContext().world();
                return w.validTarget(w.aimedTarget(8));
            }
            return c.event() instanceof EntityPerceivedEvent p && ${check};
        }
        @Override public void execute(GhostAbilityContext c) { executeWithResult(c); }
        @Override public boolean executeWithResult(GhostAbilityContext c) {
            if (!c.isModuleAvailable()) return false;
            var m = c.getModuleContext();
            if (c.event() == null) {
                return m.world().attack(m.world().aimedTarget(8),
                        ModDamageTypes.${s.damage}, m.intensity());
            }
            if (!(c.event() instanceof EntityPerceivedEvent p) || !(${check})) return false;
            return m.world().attack(player, ModDamageTypes.${s.damage}, m.intensity());
        }
    }`;
  }

  /* ---------- 模板：破坏反击 ---------- */
  function tplDestruction(s) {
    return `

    @Override public List<GhostRule> getRules() { return List.of(new DestructionRule()); }

    @Override public List<GhostAbility> getIntrinsicAbilities() { return List.of(new RetaliationAbility()); }

    private static LivingEntity target(GhostEvent e) {
        return e instanceof DestructionAttemptEvent d ? d.getAttacker() : null;
    }

    private static final class DestructionRule implements GhostRule {
        @Override public ResourceLocation getId() { return RULE; }
        @Override public boolean supports(GhostEvent e) { return e instanceof DestructionAttemptEvent; }
        @Override public boolean canTrigger(GhostRuleContext c, GhostEvent e) {
            return supports(e) && !((DestructionAttemptEvent) e).isCanceled()
                    && target(e) != null && target(e).isAlive();
        }
        @Override public void onTrigger(GhostRuleContext c, GhostEvent e) {
            LivingEntity t = target(e);
            if (t == null) return;
            c.submitAbilityInfluence(ATTACK, e, t.getUUID(),
                    GhostInfluenceType.ATTACK, c.getModuleContext().intensity());
        }
    }

    private static final class RetaliationAbility implements GhostAbility {
        @Override public boolean isPublicSkill() { return false; }
        @Override public ResourceLocation getId() { return ATTACK; }
        @Override public ResourceLocation iconTexture() { return ICON; }
        @Override public GhostAbilityInfluence activeInfluence(GhostAbilityContext c) {
            return GhostAbilityInfluence.of(
                    c.event() instanceof DestructionAttemptEvent ? target(c.event()) : null,
                    GhostInfluenceType.ATTACK, c.getModuleContext().intensity());
        }
        @Override public boolean canExecute(GhostAbilityContext c) {
            return c.event() instanceof DestructionAttemptEvent d && !d.isCanceled()
                    && target(c.event()) != null && target(c.event()).isAlive();
        }
        @Override public void execute(GhostAbilityContext c) { executeWithResult(c); }
        @Override public boolean executeWithResult(GhostAbilityContext c) {
            if (!canExecute(c)) return false;
            LivingEntity attacker = target(c.event());
            boolean ok = c.getModuleContext().world().attack(attacker,
                    ModDamageTypes.${s.damage}, c.getModuleContext().intensity());
            if (ok && c.event() instanceof DestructionAttemptEvent d) d.cancel();
            return ok;
        }
    }`;
  }

  function generateTemplateBody(s) {
    if (s.template === 'contact') return tplContact(s);
    if (s.template === 'door') return tplDoor(s);
    if (s.template === 'perception') return tplPerception(s);
    if (s.template === 'destruction') return tplDestruction(s);
    return '';
  }

  /* ---------- 完整类 ---------- */
  function generateJava(s) {
    const className = toPascal(s.path) + 'Module';
    const header = generateHeader(s);
    const imports = generateImports(s);
    const body = generateTemplateBody(s);
    const base = generateBaseMethods(s);
    return `${header}package com.qidate.qisplan2.ghost.module.implementation;

${imports}
public final class ${className} implements GhostModule {
    public static final ResourceLocation ID = id("${s.path}");
    public static final ResourceLocation ATTACK = id("${s.path}/attack");
    private static final ResourceLocation RULE = id("${s.path}/rule");
    private static final ResourceLocation MEDIUM = id("${s.path}/medium");
    private static final ResourceLocation ICON = ResourceLocation.parse("${s.icon}");

    private static ResourceLocation id(String p) {
        return ResourceLocation.fromNamespaceAndPath("qisplan2", p);
    }
${base}
${body}
}
`;
  }

  function getFilename(s) {
    return toPascal(s.path) + 'Module.java';
  }

  /* ---------- 下载 ---------- */
  function download(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- 交互 ---------- */
  let currentJava = '';
  let currentFilename = '';

  function prepare() {
    const state = readState();
    const errors = validate(state);
    if (errors.length > 0) {
      alert('请先修正：\n\n· ' + errors.join('\n· '));
      return null;
    }
    currentJava = generateJava(state);
    currentFilename = getFilename(state);
    return { state };
  }

  function doPreview() {
    if (!prepare()) return;
    $('#preview-code').textContent = currentJava;
    $('#preview-filename').textContent = currentFilename;
    $('#preview-modal').hidden = false;
  }

  function doDownload() {
    if (!prepare()) return;
    download(currentFilename, currentJava);
  }

  function closeModal() {
    $('#preview-modal').hidden = true;
  }

  function initTemplateToggle() {
    const sel = $('#f-template');
    sel.addEventListener('change', () => {
      $$('.template-fields').forEach(el => {
        el.hidden = el.dataset.template !== sel.value;
      });
    });
  }

  function init() {
    initTemplateToggle();
    addCorrosionRow('SKIN', 60);

    $('#btn-add-corrosion').addEventListener('click', () => addCorrosionRow('GLOBAL', 20));
    $('#btn-preview').addEventListener('click', doPreview);
    $('#btn-download').addEventListener('click', doDownload);
    $('#btn-modal-close').addEventListener('click', closeModal);
    $('#preview-modal').addEventListener('click', (e) => {
      if (e.target === $('#preview-modal')) closeModal();
    });
    $('#btn-modal-copy').addEventListener('click', async () => {
      if (!currentJava) return;
      try {
        await navigator.clipboard.writeText(currentJava);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = currentJava;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      const btn = $('#btn-modal-copy');
      btn.textContent = '已复制 ✓';
      setTimeout(() => { btn.textContent = '复制'; }, 1400);
    });
    $('#btn-modal-download').addEventListener('click', () => {
      if (currentJava) download(currentFilename, currentJava);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#preview-modal').hidden) closeModal();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();