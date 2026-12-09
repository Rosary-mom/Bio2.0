/* vault-klang.js — Erkennungsmotive von Fidelio, live per Web Audio.
   Keine Audiodateien. a¹ = 434 Hz. Standardmäßig stumm, bis der Schalter „Klang“ an ist. */
(function () {
  "use strict";
  var STORAGE = "rosary-atlas-klang";
  var A4 = 434;

  var ALIAS = {
    regiedirektor: "GB-RDIR",
    regie: "GB-REGIE",
    cos: "GB-COS",
    mathe: "GB-MATHE",
    rosary2: "SC-06",
    afk: "AF-KULT",
    marvin: "GB-MARVIN",
    cockpit: "WW-COCKPIT",
    daten_scout: "GB-DATEN",
    doc: "GB-DOC",
    m_ern: "MT-ERN",
    m_bew: "MT-BEW",
    m_sch: "MT-SCHLAF",
    m_af: "MT-AF",
    evidenz: "MT-EVI",
    archy: "GB-ARCHY",
    buecher: "GB-BUECHER",
    fidelio: "GB-FIDELIO"
  };

  var EBENE_LAYER = {
    "Inhaber": "uwe",
    "Grok-Bot-Ebene": "grok_bots",
    "Hermes-Ebene (lokal, ROSARY-ATLAS)": "hermes",
    "Gemini-Bereich (geplant)": "grok_bots"
  };

  var data = null;
  var byAgent = Object.create(null);
  var byLayer = Object.create(null);
  var instruments = Object.create(null);
  var enabled = false;
  var ctx = null;
  var master = null;
  var hallSend = null;
  var voices = [];
  var playToken = 0;
  var layerUntil = 0;
  var queuedAgent = null;
  var queueTimer = 0;
  var lastPlay = { id: "", at: 0 };

  function motifIdToAgent(id) {
    if (ALIAS[id]) return ALIAS[id];
    var digits = String(id).match(/^([a-z]+)(\d+)$/);
    if (digits) return digits[1].toUpperCase() + "-" + digits[2];
    return String(id).toUpperCase().replace(/_/g, "-");
  }

  function load() {
    data = window.ERKENNUNGSMOTIVE || null;
    if (!data) return;
    instruments = data.instruments || {};
    (data.node_motifs || []).forEach(function (m) {
      byAgent[motifIdToAgent(m.id)] = m;
    });
    (data.layer_motifs || []).forEach(function (m) {
      byLayer[m.layer] = m;
    });
    try { enabled = localStorage.getItem(STORAGE) === "1"; } catch (e) { enabled = false; }
  }

  function midiToHz(midi) {
    return A4 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureCtx() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = (data && data.master && data.master.master_gain) || 0.8;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -3;
    comp.knee.value = 0;
    comp.ratio.value = 12;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    var delay = ctx.createDelay(2.2);
    delay.delayTime.value = 0.17;
    var fb = ctx.createGain();
    fb.gain.value = 0.22;
    var damp = ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.frequency.value = 1800;
    hallSend = ctx.createGain();
    hallSend.gain.value = 1;
    hallSend.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    damp.connect(master);
    master.connect(comp);
    comp.connect(ctx.destination);
    return ctx;
  }

  function resume() {
    if (!enabled) return Promise.resolve();
    ensureCtx();
    if (!ctx) return Promise.resolve();
    if (ctx.state === "suspended") return ctx.resume();
    return Promise.resolve();
  }

  function stopVoices() {
    var now = ctx ? ctx.currentTime : 0;
    voices.forEach(function (v) {
      try {
        if (v.gain) {
          v.gain.gain.cancelScheduledValues(now);
          v.gain.gain.setValueAtTime(Math.max(v.gain.gain.value, 0.0001), now);
          v.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
        }
        if (v.stop) v.stop(now + 0.05);
      } catch (e) { /* already stopped */ }
    });
    voices = [];
  }

  function track(node, gain) {
    voices.push({ stop: function (t) { try { node.stop(t); } catch (e) { /* noop */ } }, gain: gain });
  }

  function cutoffValue(spec, freq) {
    if (typeof spec === "number") return spec;
    if (spec == null) return 2000;
    var s = String(spec);
    if (s.indexOf("min(8000") === 0) return Math.min(8000, 8 * freq);
    if (s.indexOf("max(200") === 0) return Math.max(200, 1.5 * freq);
    var n = parseFloat(s);
    return isNaN(n) ? 2000 : n;
  }

  function applyEnvelope(param, t, dur, env, peak) {
    var a = Math.min(env.attack_s || 0.01, dur * 0.45);
    var d = env.decay_s || 0.1;
    var s = env.sustain == null ? 0.6 : env.sustain;
    var end = t + Math.max(dur, a + 0.02);
    var sustain = Math.max(peak * s, 0.0001);
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t + a);
    var decayAt = Math.min(t + a + d, end - 0.02);
    if (decayAt > t + a + 0.005) param.exponentialRampToValueAtTime(sustain, decayAt);
    param.exponentialRampToValueAtTime(0.0001, end);
    return end;
  }

  function scheduleVoice(inst, freq, t, dur, velocity) {
    if (!ctx || !inst) return;
    var peak = (inst.gain || 0.15) * (velocity == null ? 0.7 : velocity);
    var voice = ctx.createGain();
    voice.gain.value = 0.0001;
    var filter = null;
    var dest = voice;
    if (inst.filter) {
      filter = ctx.createBiquadFilter();
      filter.type = inst.filter.typ || "lowpass";
      filter.Q.value = inst.filter.q == null ? 0.7 : inst.filter.q;
      var startCut = cutoffValue(inst.filter.cutoff_hz, freq);
      filter.frequency.setValueAtTime(startCut, t);
      var fenv = inst.filter.huellkurve;
      if (fenv) {
        var ziel = fenv.ziel_hz != null ? fenv.ziel_hz : cutoffValue(fenv.ziel, freq);
        if (ziel) filter.frequency.exponentialRampToValueAtTime(Math.max(ziel, 40), t + (fenv.zeit_s || 0.3));
      }
      filter.connect(voice);
      dest = filter;
    }
    voice.connect(master);
    if (hallSend && inst.hall_hinweis && inst.hall_hinweis.send) {
      var send = ctx.createGain();
      send.gain.value = inst.hall_hinweis.send;
      voice.connect(send);
      send.connect(hallSend);
    }
    applyEnvelope(voice.gain, t, dur, inst.huellkurve || {}, peak);

    if (inst.synthese && inst.synthese.indexOf("FM") === 0 && inst.fm) {
      var carrier = ctx.createOscillator();
      carrier.type = "sine";
      carrier.frequency.setValueAtTime(freq, t);
      var mod = ctx.createOscillator();
      mod.type = inst.fm.modulator_typ || "sine";
      var ratio = inst.fm.ratio || 1;
      mod.frequency.setValueAtTime(freq * ratio, t);
      var modGain = ctx.createGain();
      var i0 = (inst.fm.index_start || 1) * freq * ratio;
      var i1 = (inst.fm.index_ende == null ? 0.2 : inst.fm.index_ende) * freq * ratio;
      modGain.gain.setValueAtTime(i0, t);
      modGain.gain.exponentialRampToValueAtTime(Math.max(i1, 0.001), t + (inst.fm.index_decay_s || 0.4));
      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(dest);
      carrier.start(t);
      mod.start(t);
      carrier.stop(t + dur + 0.05);
      mod.stop(t + dur + 0.05);
      track(carrier, voice);
      track(mod, null);
      return;
    }

    var oscs = inst.oszillatoren || [{ typ: "sine", ratio: 1, amplitude: 1 }];
    var lfo = null;
    var lfoGain = null;
    if (inst.vibrato) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = inst.vibrato.rate_hz || 5;
      lfoGain = ctx.createGain();
      var depth = inst.vibrato.tiefe_cents || 6;
      var lag = inst.vibrato.verzoegerung_s || 0;
      lfoGain.gain.setValueAtTime(0, t);
      lfoGain.gain.setValueAtTime(depth, t + Math.min(lag, dur));
      lfo.connect(lfoGain);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
      track(lfo, null);
    }
    oscs.forEach(function (spec) {
      var osc = ctx.createOscillator();
      osc.type = spec.typ || "sine";
      osc.frequency.setValueAtTime(freq * (spec.ratio || 1), t);
      if (spec.detune_cents) osc.detune.setValueAtTime(spec.detune_cents, t);
      if (lfoGain) lfoGain.connect(osc.detune);
      var og = ctx.createGain();
      var amp = spec.amplitude == null ? 1 : spec.amplitude;
      var factor = spec.huellkurve_faktor == null ? 1 : spec.huellkurve_faktor;
      og.gain.value = amp;
      if (factor < 1) {
        og.gain.setValueAtTime(amp, t);
        og.gain.exponentialRampToValueAtTime(Math.max(amp * factor, 0.0001), t + dur * Math.max(factor, 0.25));
      }
      osc.connect(og);
      og.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.05);
      track(osc, voice);
    });

    if (inst.rauschanteil) {
      var nd = inst.rauschanteil.dauer_s || 0.06;
      var len = Math.max(1, Math.floor(ctx.sampleRate * nd));
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var ch = buf.getChannelData(0);
      for (var i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = ctx.createBufferSource();
      src.buffer = buf;
      var bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq * (inst.rauschanteil.mitte_hz_faktor || 2);
      bp.Q.value = 0.8;
      var ng = ctx.createGain();
      ng.gain.value = inst.rauschanteil.amplitude || 0.03;
      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(t);
      src.stop(t + nd + 0.02);
      track(src, voice);
    }
  }

  function scheduleMotif(motif, when, cap) {
    var inst = instruments[motif.instrument];
    (motif.notes || []).forEach(function (n) {
      if (n.start_s >= cap) return;
      var dur = Math.min(n.dur_s, cap - n.start_s);
      if (dur <= 0.02) return;
      var freq = n.hz || midiToHz(n.midi);
      scheduleVoice(inst, freq, when + n.start_s, dur, n.velocity);
    });
  }

  function playNode(agentId, fromGesture) {
    if (!enabled || !data) return;
    ensureCtx();
    if (!ctx) return;
    var run = function () {
      if (!ctx || ctx.state !== "running") return;
      playNodeReady(agentId);
    };
    if (ctx.state === "running") run();
    else if (fromGesture) {
      var pending = ctx.resume();
      if (pending && pending.then) pending.then(run);
    }
  }

  function playNodeReady(agentId) {
    var nowMs = Date.now();
    if (lastPlay.id === agentId && nowMs - lastPlay.at < 350) return;
    var motif = byAgent[agentId];
    if (!motif) return;
    var now = ctx.currentTime;
    if (layerUntil > now + 0.05) {
      queuedAgent = agentId;
      if (queueTimer) clearTimeout(queueTimer);
      var wait = Math.max(0, (layerUntil - now) * 1000);
      var token = playToken;
      queueTimer = setTimeout(function () {
        if (token !== playToken || !enabled) return;
        queuedAgent = null;
        playNodeNow(motif, agentId);
      }, wait);
      return;
    }
    playNodeNow(motif, agentId);
  }

  function playNodeNow(motif, agentId) {
    stopVoices();
    playToken += 1;
    layerUntil = 0;
    lastPlay.id = agentId;
    lastPlay.at = Date.now();
    var now = ctx.currentTime;
    scheduleMotif(motif, now, 1);
  }

  function playEbene(ebene) {
    if (!enabled || !data) return;
    if (!ebene) {
      playToken += 1;
      layerUntil = 0;
      queuedAgent = null;
      stopVoices();
      return;
    }
    var layerId = EBENE_LAYER[ebene];
    var motif = layerId && byLayer[layerId];
    if (!motif) return;
    resume().then(function () {
      if (!ctx || ctx.state !== "running") return;
      stopVoices();
      playToken += 1;
      queuedAgent = null;
      if (queueTimer) clearTimeout(queueTimer);
      var now = ctx.currentTime;
      scheduleMotif(motif, now, 2);
      layerUntil = now + Math.min(motif.total_s || 2, 2);
      lastPlay.id = "layer:" + layerId;
      lastPlay.at = Date.now();
    });
  }

  function isEnabled() { return enabled; }

  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem(STORAGE, enabled ? "1" : "0"); } catch (e) { /* private mode */ }
    if (enabled) {
      resume();
    } else {
      playToken += 1;
      layerUntil = 0;
      queuedAgent = null;
      stopVoices();
    }
    return enabled;
  }

  load();

  window.VaultKlang = {
    isEnabled: isEnabled,
    toggle: toggle,
    playNode: playNode,
    playEbene: playEbene,
    motifFor: function (id) { return byAgent[id] || null; },
    layerForEbene: function (ebene) { return EBENE_LAYER[ebene] ? byLayer[EBENE_LAYER[ebene]] : null; },
    agentCount: function () { return Object.keys(byAgent).length; }
  };
})();
