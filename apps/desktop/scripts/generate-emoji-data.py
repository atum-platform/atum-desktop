#!/usr/bin/env python3
# Builds src/matrix/emoji-data.ts from Unicode's emoji-test.txt (https://unicode.org/Public/emoji/16.0/emoji-test.txt).
# Usage: python3 -I scripts/generate-emoji-data.py <emoji-test.txt> src/matrix/emoji-data.ts

import re, sys, json
src, out = sys.argv[1], sys.argv[2]
MAX_E = 15.0
GROUP_KEYS = {
 'Smileys & Emotion': 'smileys', 'People & Body': 'people', 'Animals & Nature': 'nature', 'Food & Drink': 'food',
 'Travel & Places': 'travel', 'Activities': 'activities', 'Objects': 'objects', 'Symbols': 'symbols', 'Flags': 'flags'
}
TONES = ['1F3FB','1F3FC','1F3FD','1F3FE','1F3FF']
group = None
order = []
groups = {}
fq = set()
names = {}
for line in open(src, encoding='utf-8'):
    m = re.match(r'# group: (.*)', line)
    if m:
        group = m.group(1).strip(); continue
    m = re.match(r'([0-9A-F ]+?)\s*; fully-qualified\s*# (\S+) E(\d+\.\d+) (.*)$', line)
    if not m: continue
    cps, emoji, ver, name = m.group(1).split(), m.group(2), float(m.group(3)), m.group(4).strip()
    fq.add(tuple(cps))
    if group not in GROUP_KEYS or ver > MAX_E: continue
    if any(t in cps for t in TONES): continue  # tone variants are derived
    if ':' in name and group != 'Flags' and 'skin tone' in name: continue
    groups.setdefault(GROUP_KEYS[group], []).append((cps, emoji, name))
result = []
for key in GROUP_KEYS.values():
    entries = []
    for cps, emoji, name in groups.get(key, []):
        base = [c for c in cps if c != 'FE0F']
        toned = len(base) == 1 and all(tuple(base + [t]) in fq for t in TONES)
        n = name.replace('|', ' ').replace(';', ' ')
        if n.startswith('flag: '): n = n[6:] + ' flag'
        entries.append(f"{emoji}|{n}{'|t' if toned else ''}")
    result.append((key, ';'.join(entries)))
with open(out, 'w', encoding='utf-8') as f:
    f.write("/*\n * Generated from Unicode emoji-test.txt 16.0 (Unicode License v3), emoji up to E15.0 so every\n * supported system draws them. Names are CLDR short names. `|t`: the emoji takes a skin tone.\n * Copyright © 1991-2024 Unicode, Inc. Attributed in the app's open-source notices\n * (third-party/app-components.json, `unicode-emoji-data`).\n * Regenerate with apps/desktop/scripts/generate-emoji-data.py; do not edit by hand.\n */\n\n")
    f.write("export const EMOJI_GROUPS: ReadonlyArray<readonly [key: string, entries: string]> = [\n")
    for key, entries in result:
        f.write(f"  ['{key}', {json.dumps(entries, ensure_ascii=False)}],\n")
    f.write("]\n")
total = sum(len(e.split(';')) for _, e in result)
print('entries', total, 'toned', sum(e.count('|t') for _, e in result))
