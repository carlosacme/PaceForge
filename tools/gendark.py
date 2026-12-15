# Genera src/theme-dark.css (modo oscuro). Uso, desde la raíz del repo: python3 tools/gendark.py
# Para cubrir un color nuevo, agrégalo a BG/FG/BD y vuelve a generar.
def rgb(h):
    h=h.lstrip('#'); h=''.join(c*2 for c in h) if len(h)==3 else h
    return f"rgb({int(h[0:2],16)}, {int(h[2:4],16)}, {int(h[4:6],16)})"
BG={'#fff':'#131c2b','#ffffff':'#131c2b','#f8fafc':'#182235','#f6f7f9':'#182235','#fafafa':'#182235','#f1f5f9':'#1c273b','#e2e8f0':'#263244',
    '#fef2f2':'#3a1a1f','#fffbeb':'#33290f','#fff7ed':'#362212','#f0fdf4':'#11291c','#dcfce7':'#143322','#ecfdf5':'#11291c','#eff6ff':'#122640','#f0f9ff':'#122640','#fee2e2':'#3a1a1f','#fef3c7':'#33290f','#ffedd5':'#3d2614','#f5f3ff':'#221d3d','#eef2ff':'#1e2142','#fff1f2':'#3a1a1f','#f8fbff':'#182235','#eef2f7':'#1c273b','#dcf8c6':'#1d3a26'}
FG={'#0f172a':'#e8edf4','#0d1f38':'#e8edf4','#1e293b':'#e2e8f0','#334155':'#cbd5e1','#475569':'#aab6c6','#64748b':'#97a3b6','#94a3b8':'#7d8ba1',
    '#b91c1c':'#f87171','#dc2626':'#f87171','#991b1b':'#fca5a5','#b45309':'#fbbf24','#92400e':'#fcd34d','#9a3412':'#fdba74','#c2410c':'#fdba74',
    '#166534':'#4ade80','#15803d':'#4ade80','#16a34a':'#4ade80','#047857':'#34d399','#0369a1':'#7dd3fc','#1d4ed8':'#93c5fd','#4338ca':'#a5b4fc','#0e7490':'#67e8f9','#1e40af':'#93c5fd','#065f46':'#6ee7b7','#7c2d12':'#fdba74','#0f766e':'#5eead4','#3f6212':'#a3e635'}
BD={'#e2e8f0':'#2a364a','#e5e7eb':'#2a364a','#dbe2ea':'#2a364a','#f1f5f9':'#243044','#cbd5e1':'#34425a','#d6dbe3':'#34425a',
    '#fecaca':'#6b2a33','#fde68a':'#6b5418','#fed7aa':'#7a4420','#bbf7d0':'#1f5a36','#86efac':'#1f5a36','#bfdbfe':'#1e4a7a','#bae6fd':'#1e4a7a','#fca5a5':'#7f2d36','#c7d2fe':'#3a3f7a','#fdba74':'#9a5a26'}
out=["/* Generado por tools/gendark.py: modo oscuro sobre los estilos en línea.\n * Los estilos inline de React se serializan como rgb(); estas reglas con\n * !important los sustituyen solo bajo html.pf-dark. */"]
def sel(prop,val):
    r=rgb(val)
    return [f'html.pf-dark [style^="{prop}: {r}"]', f'html.pf-dark [style*="; {prop}: {r}"]']
for k,v in BG.items():
    s=sel('background',k)+sel('background-color',k)
    out.append(',\n'.join(s)+f' {{ background-color: {v} !important; }}')
for k,v in FG.items():
    out.append(',\n'.join(sel('color',k))+f' {{ color: {v} !important; }}')
for k,v in BD.items():
    s=[]
    for p in ['border','border-top','border-bottom','border-left','border-right']:
        r=rgb(k)
        for w in ['1px solid','1px dashed','2px solid','1.5px solid']:
            s+= [f'html.pf-dark [style*="{p}: {w} {r}"]']
    # dedupe and emit with property-specific overrides
    for p in ['border','border-top','border-bottom','border-left','border-right']:
        ss=[x for x in s if f'"{p}: ' in x]
        prop='border-color' if p=='border' else f'{p}-color'
        out.append(',\n'.join(ss)+f' {{ {prop}: {v} !important; }}')
open('src/theme-dark.css','w').write(open('tools/dark_base.css').read()+'\n\n'.join(out)+'\n')
print(sum(1 for l in out))
