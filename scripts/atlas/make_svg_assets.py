"""컬러 아틀라스 v2 SVG 에셋 생성기 (나노바나나 이미지가 들어오기 전 대체 에셋).
실행: python3 scripts/atlas/make_svg_assets.py
출력: public/color-atlas/assets/v2/*.svg (객체별 1파일)"""
import os

OUT = os.path.join(os.path.dirname(__file__), '../../public/color-atlas/assets/v2')
os.makedirs(OUT, exist_ok=True)

TEAMS = {
    'coral':   ('#F43F5E', '#BE123C', 'flame'),
    'cobalt':  ('#2563EB', '#1D4ED8', 'wave'),
    'gold':    ('#F59E0B', '#B45309', 'sun'),
    'emerald': ('#10B981', '#047857', 'leaf'),
    'violet':  ('#8B5CF6', '#6D28D9', 'star'),
}

# 문양: 0~100 좌표, 중심 (50,50)
SYMBOLS = {
    'flame': '<path d="M50 12c6 14 22 22 22 44a22 22 0 0 1-44 0c0-10 5-17 11-23 1 9 5 13 9 14-3-12 0-25 2-35z"/>',
    'wave': '<path d="M10 58c10-14 22-14 30-4s20 10 26-4c4-10 14-16 24-12-8 2-12 8-10 16 4 14-12 26-28 22-10-3-14-12-22-12-8 0-14 4-20 8z"/><path d="M14 78c10-6 20-6 28 0s20 6 30 0 18-6 22 0" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/>',
    'sun': '<circle cx="50" cy="50" r="17"/>' + ''.join(
        f'<rect x="46" y="8" width="8" height="16" rx="4" transform="rotate({a} 50 50)"/>' for a in range(0, 360, 45)),
    'leaf': '<path d="M20 80C16 44 40 18 84 16c2 44-24 68-60 66z"/><path d="M24 78L66 34" stroke="var(--ink,#0000)" stroke-width="5" stroke-linecap="round" opacity=".35"/>',
    'star': '<path d="M50 10l11 25 27 3-20 18 6 27-24-14-24 14 6-27-20-18 27-3z"/>',
}

def sym(name, x, y, size, color='#fff'):
    s = size / 100
    return f'<g transform="translate({x - size/2} {y - size/2}) scale({s})" fill="{color}" color="{color}">{SYMBOLS[name]}</g>'

SHADOW = '<ellipse cx="128" cy="214" rx="78" ry="14" fill="#1E293B" opacity=".18"/>'
DEFS = '''<defs>
<linearGradient id="g-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>'''

def svg(body, vb=256, extra_defs=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb} {vb}" width="{vb}" height="{vb}">{DEFS}{extra_defs}{body}</svg>\n'

def write(name, content):
    with open(os.path.join(OUT, name), 'w') as f:
        f.write(content)

# ---------- 지형 ----------
def tree(x, y, s=1.0, c='#4ADE80', d='#16A34A'):
    return (f'<rect x="{x-5*s}" y="{y-6*s}" width="{10*s}" height="{26*s}" rx="{4*s}" fill="#92400E"/>'
            f'<circle cx="{x}" cy="{y-26*s}" r="{30*s}" fill="{d}"/>'
            f'<circle cx="{x-6*s}" cy="{y-32*s}" r="{24*s}" fill="{c}"/>'
            f'<circle cx="{x-14*s}" cy="{y-42*s}" r="{8*s}" fill="#fff" opacity=".35"/>')

write('terrain-meadow.svg', svg(SHADOW +
    '<path d="M52 206c20-22 132-22 152 0z" fill="#86EFAC"/>' +
    tree(100, 196, 1.15) + tree(160, 204, 0.9, '#86EFAC', '#22C55E') +
    ''.join(f'<circle cx="{x}" cy="{y}" r="6" fill="{c}"/><circle cx="{x}" cy="{y}" r="2.5" fill="#FDE047"/>'
            for x, y, c in [(70, 204, '#F472B6'), (190, 198, '#FB7185'), (132, 210, '#FDE68A')])))

write('terrain-crystal.svg', svg(SHADOW +
    '<path d="M60 210l20-26h96l22 26z" fill="#94A3B8"/><path d="M60 210l20-26h96l22 26z" fill="url(#g-top)"/>' +
    '<path d="M128 40l30 56-30 112-30-112z" fill="#60A5FA"/><path d="M128 40l30 56-30 112z" fill="#2563EB"/><path d="M128 40l-12 56h24z" fill="#DBEAFE"/>' +
    '<path d="M84 104l20 36-14 66-26-50z" fill="#93C5FD"/><path d="M84 104l20 36-14 66z" fill="#3B82F6"/>' +
    '<path d="M176 92l22 46-24 66-14-60z" fill="#93C5FD"/><path d="M176 92l22 46-24 66z" fill="#3B82F6"/>' +
    '<path d="M150 70l6-10 4 10-4 6z" fill="#fff"/>'))

write('terrain-landmark.svg', svg(SHADOW +
    '<rect x="52" y="190" width="152" height="20" rx="4" fill="#C2A27A"/><rect x="62" y="176" width="132" height="16" rx="3" fill="#E7C9A0"/>' +
    ''.join(f'<rect x="{x}" y="104" width="16" height="72" rx="3" fill="#F5E1C0"/><rect x="{x+10}" y="104" width="6" height="72" fill="#D6B48A"/>' for x in (74, 104, 136, 166)) +
    '<rect x="62" y="92" width="132" height="14" rx="3" fill="#E7C9A0"/><path d="M56 94L128 46l72 48z" fill="#D6B48A"/><path d="M76 90L128 56l52 34z" fill="#F5E1C0"/>' +
    '<circle cx="128" cy="76" r="8" fill="#F59E0B"/>'))

write('terrain-capital.svg', svg(SHADOW +
    '<path d="M60 210l14-40h108l14 40z" fill="#0F172A"/><rect x="74" y="150" width="108" height="24" rx="6" fill="#1E293B"/><rect x="74" y="150" width="108" height="8" rx="4" fill="#334155"/>' +
    '<path d="M76 140l-10-74 38 34 24-52 24 52 38-34-10 74z" fill="#FACC15"/>' +
    '<path d="M76 140l-10-74 38 34 24-52 24 52 38-34-10 74z" fill="url(#g-top)"/>' +
    '<rect x="72" y="128" width="112" height="18" rx="6" fill="#EAB308"/>' +
    '<circle cx="128" cy="137" r="7" fill="#F43F5E"/><circle cx="98" cy="137" r="5" fill="#2563EB"/><circle cx="158" cy="137" r="5" fill="#10B981"/>' +
    '<circle cx="66" cy="64" r="7" fill="#FDE047"/><circle cx="128" cy="44" r="8" fill="#FDE047"/><circle cx="190" cy="64" r="7" fill="#FDE047"/>'))

write('terrain-harbor.svg', svg(SHADOW +
    '<path d="M40 206c30-12 146-12 176 0" fill="#7DD3FC"/>' +
    '<rect x="44" y="186" width="120" height="12" rx="3" fill="#A16207"/>' + ''.join(f'<rect x="{x}" y="196" width="8" height="16" fill="#713F12"/>' for x in (54, 96, 138)) +
    '<path d="M162 210l8-120h28l8 120z" fill="#fff"/><path d="M164 180h40l2 16h-44zM167 130h34l2 18h-38z" fill="#EF4444"/>' +
    '<rect x="166" y="72" width="36" height="22" rx="4" fill="#FDE047"/><path d="M160 74l24-22 24 22z" fill="#EF4444"/>' +
    '<path d="M60 176h60l-10 12H70z" fill="#F97316"/><path d="M88 176V132l26 40z" fill="#fff"/>'))

write('terrain-fog-ruins.svg', svg(SHADOW +
    '<rect x="56" y="196" width="144" height="14" rx="4" fill="#94A3B8"/>' +
    '<path d="M66 196V112a30 30 0 0 1 60 0v84h-16v-80a14 14 0 0 0-28 0v80z" fill="#CBD5E1"/>' +
    '<path d="M138 196v-62a26 26 0 0 1 52 0v24l-8 10 6 8v20h-14v-60a12 12 0 0 0-24 0v60z" fill="#CBD5E1"/>' +
    '<rect x="98" y="80" width="28" height="10" rx="3" fill="#E2E8F0" transform="rotate(-12 112 85)"/>' +
    '<g fill="#C4B5FD" opacity=".75"><ellipse cx="90" cy="190" rx="56" ry="14"/><ellipse cx="170" cy="176" rx="48" ry="12"/><ellipse cx="128" cy="150" rx="40" ry="10" opacity=".7"/></g>'))

# ---------- 팀 본부 ----------
for team, (main, dark, symbol) in TEAMS.items():
    body = (SHADOW +
        '<rect x="56" y="200" width="144" height="12" rx="4" fill="#64748B"/>' +
        '<rect x="66" y="108" width="40" height="96" rx="4" fill="#E2E8F0"/><rect x="150" y="108" width="40" height="96" rx="4" fill="#E2E8F0"/>' +
        '<rect x="92" y="122" width="72" height="82" rx="4" fill="#F8FAFC"/><rect x="150" y="108" width="12" height="96" fill="#CBD5E1"/>' +
        ''.join(f'<rect x="{x}" y="98" width="10" height="14" rx="2" fill="#E2E8F0"/>' for x in (66, 81, 96, 150, 165, 180)) +
        f'<path d="M60 110l26-34 26 34z" fill="{main}"/><path d="M144 110l26-34 26 34z" fill="{main}"/>' +
        f'<path d="M86 110l0-34 26 34z" fill="{dark}"/><path d="M170 110l0-34 26 34z" fill="{dark}"/>' +
        f'<path d="M112 204v-34a16 16 0 0 1 32 0v34z" fill="{dark}"/>' +
        '<rect x="126" y="26" width="5" height="100" rx="2" fill="#475569"/>' +
        f'<path d="M131 28h70l-14 24 14 24h-70z" fill="{main}"/>' +
        sym(symbol, 158, 52, 34) +
        '<rect x="74" y="136" width="10" height="16" rx="5" fill="#1E293B" opacity=".7"/><rect x="172" y="136" width="10" height="16" rx="5" fill="#1E293B" opacity=".7"/>')
    write(f'hq-{team}.svg', svg(body))

# ---------- 팀 문장 ----------
for team, (main, dark, symbol) in TEAMS.items():
    body = (f'<circle cx="128" cy="134" r="104" fill="{dark}"/>'
            f'<circle cx="128" cy="124" r="104" fill="#fff"/><circle cx="128" cy="124" r="88" fill="{main}"/>'
            f'<circle cx="128" cy="124" r="88" fill="url(#g-top)" opacity=".5"/>' + sym(symbol, 128, 124, 112))
    write(f'emblem-{team}.svg', svg(body))

# ---------- 행동 아이콘 ----------
write('action-capture.svg', svg(
    '<circle cx="128" cy="128" r="112" fill="#F1F5F9"/>'
    '<rect x="96" y="40" width="10" height="168" rx="5" fill="#1E293B"/>'
    '<path d="M106 44h96l-20 32 20 32h-96z" fill="#F43F5E"/><path d="M106 44h96l-20 32 20 32h-96z" fill="url(#g-top)"/>'
    '<path d="M60 206c10-30 40-30 46-10 4 14-12 22-22 18" fill="none" stroke="#2563EB" stroke-width="12" stroke-linecap="round"/>'))

write('action-shield.svg', svg(
    '<circle cx="128" cy="128" r="112" fill="#F1F5F9"/>'
    '<path d="M128 30l82 46v58c0 46-34 80-82 96-48-16-82-50-82-96V76z" fill="#38BDF8"/>'
    '<path d="M128 30l82 46v58c0 46-34 80-82 96z" fill="#0EA5E9"/>'
    '<path d="M128 56l58 32v44c0 34-24 60-58 72-34-12-58-38-58-72V88z" fill="#E0F2FE" opacity=".55"/>'
    '<path d="M92 80l30 0-50 70z" fill="#fff" opacity=".7"/>'))

write('action-ink-trap.svg', svg(
    '<circle cx="128" cy="128" r="112" fill="#F1F5F9"/>'
    '<path d="M128 46c14 0 18 20 30 22s26-14 36 0-8 28 0 40 30 10 30 26-24 18-30 30 6 34-10 40-26-14-40-12-22 26-38 18-6-30-18-38-38-2-40-20 20-22 22-34-14-30 0-40 24 6 36 0 8-32 22-32z" fill="#1E293B"/>'
    '<circle cx="200" cy="66" r="10" fill="#1E293B"/><circle cx="48" cy="196" r="8" fill="#1E293B"/>'
    '<path d="M98 150l60-40M98 110l60 40" stroke="#A78BFA" stroke-width="12" stroke-linecap="round"/>'
    '<circle cx="128" cy="130" r="14" fill="#8B5CF6"/>'))

# ---------- UI ----------
write('ui-paint.svg', svg(
    '<defs><linearGradient id="rb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F43F5E"/><stop offset=".35" stop-color="#F59E0B"/><stop offset=".65" stop-color="#10B981"/><stop offset="1" stop-color="#2563EB"/></linearGradient></defs>'
    '<path d="M128 24c30 48 76 92 76 138a76 76 0 0 1-152 0c0-46 46-90 76-138z" fill="url(#rb)"/>'
    '<path d="M98 150a30 30 0 0 0 18 40" stroke="#fff" stroke-width="14" stroke-linecap="round" fill="none" opacity=".6"/>'))

write('ui-trophy.svg', svg(
    '<rect x="78" y="206" width="100" height="22" rx="6" fill="#1E293B"/><rect x="108" y="160" width="40" height="50" fill="#EAB308"/>'
    '<path d="M64 36h128v54a64 64 0 0 1-128 0z" fill="#FACC15"/><path d="M128 36h64v54a64 64 0 0 1-64 64z" fill="#EAB308"/>'
    '<path d="M64 56H34c0 40 20 56 40 58M192 56h30c0 40-20 56-40 58" fill="none" stroke="#FACC15" stroke-width="12"/>'
    '<path d="M128 62l16 9v18l-16 9-16-9V71z" fill="#fff" opacity=".85"/>'))

write('board-ocean.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">'
    '<defs><linearGradient id="o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38BDF8"/><stop offset="1" stop-color="#0EA5E9"/></linearGradient></defs>'
    '<rect width="256" height="256" fill="url(#o)"/>'
    '<g fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="5" stroke-linecap="round">'
    '<path d="M20 60c10-8 20-8 30 0s20 8 30 0"/><path d="M150 40c10-8 20-8 30 0s20 8 30 0"/>'
    '<path d="M90 140c10-8 20-8 30 0s20 8 30 0"/><path d="M190 200c10-8 20-8 30 0s20 8 30 0"/><path d="M10 210c10-8 20-8 30 0s20 8 30 0"/></g></svg>\n')

print('wrote', len(os.listdir(OUT)), 'files to', os.path.abspath(OUT))
