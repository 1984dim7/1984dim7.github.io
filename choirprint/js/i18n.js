// UI strings. The site is English only; text set from script (toasts, share text, demo labels) lives here too.
export const STRINGS = {
  nav_demo: 'Demo',
  nav_workflow: 'DAW Workflow',
  nav_specs: 'Specs',
  nav_buy: 'Buy — $29',

  hero_spec: 'VST3 · AU · Standalone | macOS 14+ · Windows 10/11 x64 | 100% Offline',
  hero_title: 'Isolate singers even in close harmony.',
  hero_sub:
    'Drop an a cappella recording or backing-vocal bus into Choirprint. Isolate up to 7 individual singers locally on your computer with sample-accurate breath residual and multi-track MIDI.',
  hero_cta_demo: 'Play Separation Demo',
  hero_cta_buy: 'Buy License — $29',

  preset_1_label: 'Silent Night',
  preset_1_badge: 'Choral TTBB',
  preset_2_label: 'Harmony',
  preset_2_badge: 'Rock Chorus',
  ab_label: 'Compare',
  mode_orig: 'Full Mix (Original)',
  mode_sep: 'Isolated Voices',

  layer_spec: 'Spectrogram',
  layer_pitch: 'Pitch f0',
  layer_notes: 'MIDI Notes',
  source_synth: 'Synth Preview',
  source_real: 'Choirprint Engine Stems',
  sidebar_voices: 'VOICES',
  residual_name: 'Residual',
  residual_sub: 'Breath & Air',
  stage_guide: 'Click [S] on Baritone, Tenor II, or Residual to isolate a single part',
  start_play_cta: 'Play 4-Part Separation Demo',
  start_play_hint: 'Solo individual voices or switch Full Mix / Isolated Voices while playing',
  mobile_os_note: 'Note: Choirprint is a desktop plugin for macOS and Windows.',
  mobile_all_voices: 'All Voices',
  btn_play: 'Play',
  btn_stop: 'Stop',
  tone_label: 'MIDI Tone',
  btn_export_midi: 'Export .mid',

  demo_bridge_text:
    'Every voice stem above was separated offline by Choirprint\'s local engine. To hear it on your own recordings, the plugin runs as a full-featured 15-minute demo before you buy.',
  demo_bridge_cta: 'Get Choirprint — $29 (macOS / Windows)',

  credit_prefix: 'Demo source:',
  credit_preset_1:
    'Silent Night (Franz Xaver Gruber / Joseph Mohr, 1818) — US Army Chorus, Public Domain (PDM 1.0).',
  credit_preset_2:
    '"Harmony" by Snowflake (ccMixter) — Licensed under Creative Commons Attribution 3.0 (CC BY 3.0).',

  wf_kicker: 'Inside Your DAW',
  wf_title: 'From a single harmony bus to editable per-voice tracks.',
  wf_desc:
    'Built for arrangers, choir directors, and producers working with stacked vocals. Inspect pitch trajectories, fix voice crossings before bouncing, and drag stems straight onto your timeline.',
  diag_head_left: 'Signal Flow · Local ONNX Engine',
  diag_in_label: 'Input Track',
  diag_in_title: 'Vocal Harmony Bus',
  diag_in_sub: 'A cappella / Choir / Backing Vox (up to 5m)',
  diag_foot_left: 'Drag directly onto DAW timeline',
  diag_foot_right: 'Sum(Voices + Residual) = Exact Original (0 dB)',
  wf_1_title: 'Capture or Drop',
  wf_1_desc:
    'Arm Transfer and play your vocal track inside the DAW, or drop a WAV, AIFF, FLAC, MP3, or M4A file directly onto the window (up to 5 minutes per clip).',
  wf_2_title: 'Fix Voice Crossings Before Export',
  wf_2_desc:
    'Inspect spectrogram, f0 pitch contours, and MIDI notes together. Solo individual voices, paint assignments, swap two crossed voices across a selection, shift octaves (8va+/8va-), split or join notes, and re-separate only the visible range.',
  wf_3_title: 'Sample-Accurate WAV + Multi-Track MIDI',
  wf_3_desc:
    'All separated voice stems plus the Breath & Air Residual sum sample-accurately back to the original audio at 0 dB — pull a single harmony part down by 3 dB or EQ it without phase smearing. Drag individual WAVs or SMF Format 1 MIDI straight onto your timeline.',

  spec_kicker: 'Boundaries & Specs',
  spec_title: 'What Choirprint does — and what it doesn\'t.',
  spec_desc:
    'Choirprint focuses strictly on multi-singer voice separation, not full-mix stem splitting. Please confirm your source material and system before purchasing.',
  bnd_yes_head: 'Designed For',
  bnd_yes_1: 'A cappella choirs and vocal ensembles (SATB, TTBB, SSAA, 2–7 voices)',
  bnd_yes_2: 'Isolated backing-vocal stems and stacked harmony buses in your DAW',
  bnd_yes_3: 'Dry to moderate room reverb recordings where individual pitches are audible',
  bnd_yes_4: 'Vocal transcription, rehearsal part prep, and per-voice level or EQ balancing',
  bnd_no_head: 'Not Designed For',
  bnd_no_1: 'Full mixes containing drums, guitars, piano, or synth accompaniment (no instrumental separation)',
  bnd_no_2: 'Dense clusters exceeding 7 simultaneous voices',
  bnd_no_3: 'Heavily distorted screams, vocoders, or extreme pitch-shifted effects',
  bnd_no_4: 'Phones, tablets, or Linux (desktop macOS and Windows only)',

  sys_head: 'System Requirements & Technical Specifications',
  sys_os_k: 'Operating System',
  sys_os_v: 'macOS 14.0 Sonoma or later (Apple Silicon or Intel) · Windows 10 / 11 (64-bit)',
  sys_fmt_k: 'Plugin Formats',
  sys_fmt_v: 'VST3 · Audio Unit (AU, macOS only) · Standalone app',
  sys_daw_k: 'Tested DAWs',
  sys_daw_v: 'Logic Pro · Ableton Live · Cubase · Reaper · Studio One',
  sys_in_k: 'Audio Input',
  sys_in_v: 'Vocals-only tracks · WAV, AIFF, FLAC, MP3, M4A · up to 5 minutes per clip',
  sys_out_k: 'Output',
  sys_out_v: 'Up to 7 per-voice WAV stems + sample-accurate Residual WAV + multi-track SMF Format 1 MIDI',
  sys_eng_k: 'Processing & Network',
  sys_eng_v: 'Bundled ONNX Runtime · 100% local on-device · Zero network requests or telemetry',
  sys_lic_k: 'Licensing',
  sys_lic_v: 'Offline signed license key (AA1-) · Up to 2 personal computers at a time · No iLok, no background daemon',

  price_kicker: 'Direct Purchase',
  price_title: 'Perpetual license. $29, direct from the developer.',
  price_desc: 'No subscriptions, no iLok, no background daemons, and no internet connection required after download.',
  price_name: 'Choirprint v1 — Perpetual License',
  price_sub: 'VST3 · AU · Standalone · macOS 14+ · Windows 10/11 x64',
  price_term: 'USD · One-time purchase',
  price_f1: 'VST3, AU, and Standalone app included',
  price_f2: 'Up to 7 voices + sample-accurate Residual WAV',
  price_f3: 'Multi-track SMF Format 1 MIDI export',
  price_f4: 'Offline signed license key for up to 2 of your own computers at a time',
  price_f5: 'Zero cloud upload, telemetry, or background manager',
  price_f6: 'All v1.x updates included at no extra cost',
  price_precheck:
    'Before purchasing: Requires macOS 14.0+ (Apple Silicon or Intel) or Windows 10/11 (64-bit), and vocals-only input (no instrumental separation).',
  mobile_checkout_note:
    'Desktop plugin for macOS and Windows. Your download links and offline license key are emailed immediately after checkout so you can open them on your computer.',
  price_cta: 'Purchase Choirprint — $29 (via Stripe)',
  price_trial_note:
    'Try it in your own DAW first: the installer runs as a full-featured 15-minute demo (the timer starts when you first load audio and pauses whenever Choirprint is closed). Enter your license key at any time to unlock it — the same build, nothing to reinstall.',
  trial_dl_prefix: 'Download the installer (trial included):',
  trial_dl_mac: 'macOS 14+ (Apple Silicon / Intel)',
  trial_dl_win: 'Windows 10 / 11 (64-bit)',
  price_refund_summary:
    'Because an offline license key is issued immediately, general refunds are not offered; however, if a reproducible technical defect prevents Choirprint from running on a supported computer, contact support within 14 days for a full refund.',
  price_refund_link: 'Read Refund Policy',

  faq_kicker: 'FAQ',
  faq_title: 'Frequently asked questions',
  faq_1_q: 'Does Choirprint separate vocals from drums, guitars, or full mixes?',
  faq_1_a:
    'No. Choirprint is purpose-built for vocals-only audio: a cappella choirs, vocal ensembles, and backing-vocal or harmony stems you already have in your DAW. Focusing purely on polyphonic vocals yields cleaner voice tracking and keeps the plugin lightweight.',
  faq_2_q: 'What does sample-accurate Residual reconstruction mean in practice?',
  faq_2_a:
    'Choirprint computes the Residual stem directly as the exact difference between the input audio and the sum of all separated voice stems. Summing all voice stems plus Residual at 0 dB reconstructs the original recording sample-for-sample, so trimming a single harmony part by -3 dB or applying EQ will not introduce phase hollowness.',
  faq_3_q: 'How does the offline license key work, and how many computers can I install it on?',
  faq_3_a:
    'Immediately after checkout, Stripe emails your download link and an offline signed license key (AA1-...). Paste or load it once inside Choirprint — no internet connection, account login, iLok, or background daemon is ever required. One personal license covers up to 2 of your own computers at a time (for example, your studio desktop and laptop). When you replace a computer, remove Choirprint from the old one. Sharing keys with other people is prohibited.',
  faq_4_q: 'Is there a free trial, and what is the refund policy?',
  faq_4_a:
    'Yes. The same installer runs as a full-featured 15-minute demo: every feature, including WAV and MIDI export, with the timer starting when you first load audio and pausing whenever Choirprint is closed. Check it on your own vocals and DAW before you buy. Because offline keys cannot be revoked remotely, general refunds are not offered; however, if a reproducible technical defect prevents normal use on a supported computer, contact support within 14 days for a full refund.',
  faq_5_q: 'Which computers does Choirprint run on?',
  faq_5_a:
    'Choirprint v1 runs on macOS 14.0 or later (Apple Silicon and Intel Macs, one Universal installer) and on Windows 10 or 11 (64-bit). On macOS it installs VST3, Audio Unit, and a Standalone app; on Windows, VST3 and a Standalone app.',

  maker_kicker: 'Made by Altview Audio',
  maker_desc:
    'Choirprint is independently developed and maintained by Altview Audio in Japan. Built for working musicians, arrangers, and engineers who want fast, private tools that stay out of the way.',
  maker_contact_prefix: 'Support & inquiries:',

  footer_copy: 'Altview Audio. All rights reserved.',
  footer_terms: 'Terms',
  footer_privacy: 'Privacy',
  footer_refund: 'Refund Policy',
  share_label: 'Share',
  share_x: 'Post on X',
  share_copy: 'Copy Link',
  share_native: 'Share...',
  share_text: 'Choirprint — Separate vocal harmonies into up to 7 per-voice WAV stems, sample-accurate breath residual, and multi-track MIDI. 100% offline plugin for macOS and Windows ($29).',
  toast_copied: 'Link copied to clipboard.',
  toast_purchase: 'Checkout URL is a placeholder ($29 one-time). Ready to connect Stripe Payment Link.',
  toast_midi: 'Downloaded multi-track MIDI file (.mid) for your DAW.',
};

export function applyStrings() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const text = STRINGS[el.getAttribute('data-i18n')];
    if (text != null) el.textContent = text;
  });
  return STRINGS;
}
