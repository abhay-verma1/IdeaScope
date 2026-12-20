import pypdf
from pypdf.generic import DecodedStreamObject
p=pypdf.PdfReader('C:/Users/Abhay/Downloads/Resume.pdf').pages[0]
chars={}
for a,op in p.get_contents().operations:
 if op==b'Tf':k=a[0]
 if op==b'TJ':chars.setdefault(k,set()).update(''.join(b for b in a[0] if isinstance(b,str)))
for k in ['/F41','/F64','/F52']:print(k,''.join(sorted(chars[k])))
d=p.get_contents().get_data()
out=d[:d.index(b'BT\n/F64 9.9626 Tf 28.8 529.829')].decode('latin1')
def width(t,f='41',sz=9.9626):
 a=p['/Resources']['/Font']['/F'+f].get_object()
 return sum(333 if s==' ' else a['/Widths'][ord(s)-a['/FirstChar']] for s in t)*sz/1000
def put(x,y,t,f='41',sz=9.9626,stroke=False):
 global out
 assert not (set(t)-chars['/F'+f]-{' '}),set(t)-chars['/F'+f]-{' '}
 arr=') -333 ('.join(t.split(' '))
 out+=f'q BT /F{f} {sz} Tf {x} {y} Td '+('0.31 w 2 Tr ' if stroke else '')+f'[({arr})]TJ ET Q\n'
 return x+width(t,f,sz)
def bullet(y,t):
 put(41.617,y,'{','64')
 line=''
 for word in t.split():
  if width(line+' '+word)>529:
   put(52.8,y,line)
   line=''
   y-=11.955
  line=(line+' '+word).strip()
 put(52.8,y,line)
 return y-16.2
x=put(28.8,529.829,'IdeaSco','64')
x=put(x+.35,529.829,'p',stroke=True)
put(x+.4,529.829,'e','64')
y=515.864
for t in [
'Built a web app with Next.js and Fastify that helps developers compare their software project ideas with existing projects on GitHub.',
'Used PostgreSQL and pgvector to search 57,700 GitHub repositories for similar projects, even when developers describe the same features in different words.',
'Compared two search models using 99 labeled pairs of project ideas and repositories. The better model achieved an average precision of 92.2 percent.',
'Created reports that show similar projects, highlight trends and estimate development time and cost.',
'Added GitHub sign-in so users can save their projects and track their progress over time.']:
 y=bullet(y,t)
y-=11
put(28.8,y,'Personal Portfolio','64')
y-=14
for t in [
'Built a responsive portfolio with React, TypeScript and Tailwind CSS to showcase projects, achievements and technical skills.',
'Created reusable components for each section to simplify updates and hide sections that have no content.',
'Built a scrollable project gallery that shows navigation buttons only when the project cards do not fit on the screen.',
'Used Framer Motion to add smooth transitions and hover effects to project cards.',
'Defined shared colors, spacing and layout styles to keep the design consistent across screen sizes.']:
 y=bullet(y,t)
print(y)
def section(y,name):
 global out
 put(28.8,y+4.8,name,'52',11.9552)
 out+=f'q 0.398 w 28.8 {y} m 582.48 {y} l S Q\n'
section(258.884,'Achievements')
for i,t in enumerate(['Reached Specialist on Codeforces with a peak rating of 1,463.','Earned a 3-star rating on CodeChef with a peak rating of 1,632.','Solved more than 1,000 programming problems across coding platforms.','Passed the internal selection round for the Smart India Hackathon.']):
 bullet(242.701-i*13.9475,t)
section(176.548,'Technical Skills')
for i,(a,b) in enumerate([('Languages','C, C++, Java, Python, JavaScript, TypeScript'),('Frontend','HTML, CSS, Tailwind CSS, React, Next.js, Framer Motion'),('Backend','Node.js, Express, Fastify, PostgreSQL, pgvector, Redis')]):
 y=163.055-11.955*i
 put(put(39.599,y,a,'64'),y,': '+b)
w=pypdf.PdfWriter()
page=w.add_page(p)
s=DecodedStreamObject()
s.set_data(out.encode('latin1'))
page.replace_contents(s)
page.compress_content_streams()
w.write('output/pdf/Abhay_Kumar_Verma_Resume.pdf')


