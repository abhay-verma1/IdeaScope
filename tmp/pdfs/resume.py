from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
from pypdf import PdfReader
for f,file in [('R','calibri'),('B','calibrib')]:fm.registerFont(TTFont(f,'C:/Windows/Fonts/'+file+'.ttf'))
path='output/pdf/Abhay_Kumar_Verma_Resume.pdf'
c=Canvas(path,pagesize=A4)
c.setTitle('Abhay Kumar Verma | Full Stack Developer')
c.setAuthor('Abhay Kumar Verma')
w,h=A4
L=40
R=w-L
dark='#172B40'
blue='#096475'
ink='#243443'
y=h-51
def draw(x,s,size=11.5,f='R',color=ink,url=None):
    a=fm.stringWidth(s,f,size)
    assert x+a<=R+1,(s,x+a)
    c.setFillColor(color); c.setFont(f,size); c.drawString(x,y,s)
    if url:c.linkURL(url,(x,y-3,x+a,y+size))
    return x+a
def right(s,size=11.5,f='R',color=ink,url=None):
    draw(R-fm.stringWidth(s,f,size),s,size,f,color,url)
def section(s):
    global y
    y-=33
    x=draw(L,s.upper(),12,'B',blue)
    c.setLineWidth(.65);c.setStrokeColor('#9CBAC0');c.line(x+10,y+4,R,y+4)
    y-=24
def bullet(s):
    global y
    y-=21
    draw(L+3,'•',11,'B',blue)
    for i,line in enumerate(simpleSplit(s,'R',11.5,R-L-15)):
        if i:y-=16
        draw(L+15,line)
def row(title,s):
    global y
    x=draw(L,title,11.5,'B',dark)
    draw(L+80,s)
    y-=21
draw(L,'Abhay Kumar Verma',26,'B',dark)
right('+91 7007951082',11)
y-=19
draw(L,'Full Stack Developer',14,'B',blue)
email='abhayverma5798@gmail.com'
right(email,11,'R',blue,'mailto:'+email)
y-=18
gh='https://github.com/abhay-verma1'
draw(L,'github.com/abhay-verma1',10.8,'R',blue,gh)
li='linkedin.com/in/abhay-verma-4492b8339'
right(li,10.8,'R',blue,'https://www.'+li+'/')
section('Education')
draw(L,'National Institute of Technology Patna',13,'B',dark)
right('2024 - 2029 (expected)')
y-=21
draw(L,'Dual degree (B.Tech. and M.Tech.) in Computer Science and Engineering')
y-=18
draw(L,'Specialization in Data Science')
right('CGPA  8.58',11.5,'B')
y-=21
draw(L,'Lucknow Public School',12.5,'B',dark)
y-=21
draw(L,'Class XII (2024)   91%     |     Class X (2022)   93.6%')
section('Projects')
draw(L,'IdeaScope',13.5,'B',dark)
right('github.com/abhay-verma1/IdeaScope',10.5,'R',blue,gh+'/IdeaScope')
bullet('Built a Next.js and Fastify app that compares software project ideas with existing GitHub projects.')
bullet('Used PostgreSQL and pgvector to search 57,700 GitHub repositories for projects with similar features, even when their descriptions use different words.')
bullet('Compared two search models on 99 labeled pairs of ideas and repositories. The better model achieved 92.2% average precision.')
bullet('Built reports that show similar projects, track trends, and estimate development time and cost.')
y-=29
draw(L,'Personal Portfolio',13.5,'B',dark)
bullet('Built a responsive portfolio with React, TypeScript, and Tailwind CSS.')
bullet('Built reusable components for project cards and added navigation buttons that appear only when the cards do not fit on screen.')
bullet('Added horizontal scrolling and animated transitions with Framer Motion.')
section('Technical Skills')
row('Languages','C, C++, Java, Python, JavaScript, TypeScript')
row('Frontend','HTML, CSS, React, Next.js, Tailwind CSS, Framer Motion')
row('Backend','Node.js, Express, Fastify')
row('Databases','PostgreSQL, pgvector, Redis')
y+=21
section('Achievements')
y+=15
bullet('Reached Specialist on Codeforces with a peak rating of 1,463.')
bullet('Earned a 3-star rating on CodeChef with a peak rating of 1,632.')
bullet('Solved more than 1,000 programming problems across coding platforms.')
bullet('Passed the internal selection round for the Smart India Hackathon.')
print(y)
c.save()
p=PdfReader(path).pages
assert len(p)==1 and len(p[0]['/Annots'])==4 and 'Vibe' not in p[0].extract_text()

