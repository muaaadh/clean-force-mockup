# Composes tools/pages/*.html into site/ with the shared head, header and footer.
# Page metadata lives in <!--key: value--> lines at the top of each page.
# Tokens: {{arr}} arrow icon, {{wa}} WhatsApp icon, {{tel}} phone icon, {{year}}.
import os, re, glob
D = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(D, '..', 'site')
read = lambda n: open(os.path.join(D, 'pages', n)).read()
head, foot = read('_head.html'), read('_foot.html')
footers = {'big': read('_ftr_big.html'), 'mini': read('_ftr_mini.html')}
TOK = {
  '{{arr}}': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  '{{tel}}': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
  '{{wa}}': '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.4zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zm8.4-18.2A11.8 11.8 0 0 0 1.7 17.8L0 24l6.3-1.7a11.8 11.8 0 0 0 5.7 1.4A11.8 11.8 0 0 0 20.4 3.6z"/></svg>',
  '{{back}}': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  '{{year}}': '2026',
}
def tok(s):
    for k, v in TOK.items(): s = s.replace(k, v)
    return s
for f in sorted(glob.glob(D + '/pages/[!_]*.html')):
    src = open(f).read()
    meta = dict(re.findall(r'<!--(\w+): (.*?)-->', src))
    body = re.sub(r'<!--\w+: .*?-->\n', '', src)
    h = head.replace('{title}', meta.get('title', '')).replace('{desc}', meta.get('desc', '')).replace('{extra_head}', meta.get('head', '')).replace('{hdr_class}', meta.get('hdr', ''))
    ft = footers[meta.get('footer', 'mini')]
    out = tok(h + body + ft + foot.replace('{scripts}', meta.get('scripts', '')))
    open(os.path.join(S, os.path.basename(f)), 'w').write(out); print('built', os.path.basename(f))
