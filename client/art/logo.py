"""Makes public/logo.svg (the iPhone icon's cards over the name) and public/logo-mark.svg (the cards alone).
  pip install uharfbuzz; python3 logo.py Figtree[wght].ttf   (Google Fonts, Open Font License)"""
import os,sys
import uharfbuzz as hb
OR,WH,OR2,DEEP='#FF6A1C','#FFF6E9','#F0500F','#062B36'
def word(font,runs,size,track):
  """[(text,weight)] as one kerned path; returns path, ink x0,x1, cap height"""
  face=hb.Face(hb.Blob.from_file_path(font));u=face.upem;k=size/u;x=0;out=[];X0=X1=None
  for t,w in runs:
    f=hb.Font(face);f.set_variations({'wght':w});b=hb.Buffer();b.add_str(t);b.guess_segment_properties()
    hb.shape(f,b,{'kern':True,'liga':False})
    for i,p in zip(b.glyph_infos,b.glyph_positions):
      pts=[]
      def pt(a,c): X=(x+p.x_offset+a)*k;pts.append(X);return f'{X:.2f} {-c*k:.2f}'
      d=[];df=hb.DrawFuncs()
      df.set_move_to_func(lambda a,c,_:d.append('M'+pt(a,c)));df.set_line_to_func(lambda a,c,_:d.append('L'+pt(a,c)))
      df.set_quadratic_to_func(lambda a,c,e,g,_:d.append('Q'+pt(a,c)+' '+pt(e,g)));df.set_cubic_to_func(lambda a,c,e,g,h,j,_:d.append('C'+pt(a,c)+' '+pt(e,g)+' '+pt(h,j)))
      df.set_close_path_func(lambda _:d.append('Z'));f.draw_glyph(i.codepoint,df)
      out.append(''.join(d));X0=min(pts) if X0 is None else X0;X1=max(pts);x+=p.x_advance+track*u
  return ''.join(out),X0,X1
def mark():
  """the icon's cards at the icon's own coordinates (ink 69..960 by 215..825)"""
  A=(-24,2,28)
  R=lambda i,e,g=0:f'<rect transform="rotate({A[i]} 508 960)" x="{314+g}" y="{218+g}" width="{388-2*g}" height="{560-2*g}" rx="{62-g}" {e}/>'
  defs=o=''
  # the deep sea under the cards: it shows only in the gaps and the eye, never as an outline
  back=''.join(R(i,'',2) for i in range(3))
  for i,f in enumerate((OR,WH,OR2)):
    cut=''.join(R(j,'fill="#000" stroke="#000" stroke-width="54"') for j in range(i))
    if i==0: cut='<g transform="rotate(-24 508 960)"><circle cx="442" cy="369" r="54"/><circle cx="460" cy="350" r="16.5" fill="#fff"/></g>'
    defs+=f'<mask id="c{i}" maskUnits="userSpaceOnUse" x="-500" y="-500" width="2024" height="2024"><path fill="#fff" d="M-500-500h2024v2024h-2024z"/>{cut}</mask>'
    o+=f'<g mask="url(#c{i})">{R(i,f"fill={chr(34)}{f}{chr(34)}")}</g>'
  return f'<defs>{defs}</defs>',f'<g transform="translate(512 512) scale(.93) translate(-524.6 -532.7)"><g fill="{DEEP}">{back}</g>{o}</g>'
MX0,MX1,MY0,MY1=69,960,215,825
def stacked(font,runs,size,track,mw,gap):
  p,a,b=word(font,runs,size,track);W=b-a;k=mw/(MX1-MX0);mh=(MY1-MY0)*k;asc=size*.76
  d,m=mark();H=mh+gap+asc+size*.02;pad=6
  return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-pad} {-pad} {W+2*pad:.1f} {H+2*pad:.1f}">{d}<g transform="translate({(W-mw)/2-MX0*k:.2f} {-MY0*k:.2f}) scale({k:.4f})">{m}</g><path fill="{WH}" transform="translate({-a:.2f} {mh+gap+asc:.2f})" d="{p}"/></svg>'
if __name__=='__main__':
  pub=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public')
  v=stacked(sys.argv[1],[('MTG',480),('Clownfish',700)],160,-.02,450,60)
  open(os.path.join(pub,'logo.svg'),'w').write(v.replace('<svg ','<svg role="img" aria-label="MTGClownfish" ',1)+'\n')
  d,m=mark()
  open(os.path.join(pub,'logo-mark.svg'),'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="63 209 903 622">{d}{m}</svg>\n')
