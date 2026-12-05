import re, sys, os
D, out = sys.argv[1], sys.argv[2]
names = """pencil mouse-pointer-2 undo-2 redo-2 rotate-cw trash-2 eraser minus plus maximize save folder-open share-2 play square volume-2 volume-x
panel-left panel-right sun moon circle-help clapperboard award puzzle graduation-cap book-open sliders-horizontal code terminal wifi table check
circle-check triangle-alert octagon-alert info lightbulb star trophy rotate-ccw copy message-circle external-link download upload printer lock inbox x
chevron-right arrow-right cpu zap battery brain timer layout-grid bot wrench target flag users user log-in log-out mail key-round cloud school
clipboard-list list-checks calendar link search menu gauge circuit-board cable memory-stick binary layers history hand eye settings shield-check
copy-plus file-down file-up circle-play hourglass waves sigma toggle-right""".split()
syms = []
for n in names:
    s = open(os.path.join(D, n + '.svg'), encoding='utf-8').read()
    inner = re.search(r'<svg[^>]*>(.*)</svg>', s, re.S).group(1)
    inner = re.sub(r'\s+', ' ', inner).replace(' />', '/>').strip()
    syms.append(f'<symbol id="i-{n}" viewBox="0 0 24 24">{inner}</symbol>')
# PinSketch mark: a square-wave signal inside a rounded chip outline
syms.append('<symbol id="i-logo" viewBox="0 0 24 24"><rect x="2.5" y="2.5" width="19" height="19" rx="4.5"/><path d="M6 15.5h3v-7h3v7h3v-7h3"/></symbol>')
sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">' + ''.join(syms) + '</svg>'
js = f"""/* PinSketch — icons
 * Line icons from Lucide (https://lucide.dev), ISC licence; see THIRD-PARTY-NOTICES.md.
 * The sprite is put into the page by script so icons also work when a page is opened from a file
 * (browsers block <use href="file.svg#id"> on file://). Use: icon('save') -> inline <svg>.
 * Regenerate: tools/build_icons.py (list of names inside).
 */
'use strict';
const ICON_SPRITE = '{sprite}';
function icon(name, cls) {{ return `<svg class="i${{cls ? ' ' + cls : ''}}" aria-hidden="true"><use href="#i-${{name}}"/></svg>`; }}
(function () {{
  const add = () => {{ if (!document.getElementById('i-logo')) document.body.insertAdjacentHTML('afterbegin', ICON_SPRITE); }};
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
}})();
if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {{}}, {{ icon }});
"""
open(out, 'w', encoding='utf-8', newline='\n').write(js)
print(len(syms), 'icons,', len(js) // 1024, 'KB')
