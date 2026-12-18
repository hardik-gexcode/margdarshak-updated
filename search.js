const origin = 'https://www.marg-darshak.com';
const brand = 'Margdarshak';
const operator = 'Margdarshak Technologies Pvt Ltd';
const email = 'support@marg-darshak.com';
const image = origin + '/assets/margdarshak-brand.png';
const icon = origin + '/assets/margdarshak-icon.png';
const homeDescription = 'Margdarshak helps students and job seekers in India assess their skills, build a 90-day career plan and earn verifiable vocational course certificates.';

function escape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function metadata(path, title, description, graph, includeIcons = true) {
  const url = origin + path;
  const data = graph ? JSON.stringify({'@context':'https://schema.org','@graph':graph}).replace(/</g,'\\u003c') : '';
  return [
    '<title>'+escape(title)+'</title>',
    '<meta name="description" content="'+escape(description)+'">',
    '<link rel="canonical" href="'+escape(url)+'">',
    includeIcons && '<link rel="icon" type="image/png" sizes="384x384" href="/assets/margdarshak-icon.png"><link rel="apple-touch-icon" href="/assets/margdarshak-icon.png">',
    '<meta property="og:site_name" content="Margdarshak">',
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="en_IN">',
    '<meta property="og:title" content="'+escape(title)+'">',
    '<meta property="og:description" content="'+escape(description)+'">',
    '<meta property="og:url" content="'+escape(url)+'">',
    '<meta property="og:image" content="'+image+'">',
    '<meta property="og:image:alt" content="Margdarshak">',
    '<meta name="twitter:card" content="summary_large_image">',
    data && '<script type="application/ld+json">'+data+'</script>',
  ].filter(Boolean).join('\n');
}

function home(html) {
  const organization = {
    '@type':'Organization','@id':origin+'/#organization',name:brand,legalName:operator,
    url:origin+'/',logo:icon,description:homeDescription,email,
    contactPoint:{'@type':'ContactPoint',contactType:'customer support',email,url:origin+'/contact'}
  };
  const website = {
    '@type':'WebSite','@id':origin+'/#website',name:brand,
    alternateName:['Marg Darshak','Margdarshak Technologies'],url:origin+'/',
    inLanguage:'en-IN',publisher:{'@id':organization['@id']}
  };
  const token = process.env.GOOGLE_SITE_VERIFICATION || '';
  const verification = /^[a-zA-Z0-9_-]+$/.test(token) ? '<meta name="google-site-verification" content="'+token+'">' : '';
  const tags = verification + metadata('/', 'Margdarshak | AI Career Guidance & Vocational Courses',homeDescription,[organization,website]);
  return html.replace('<!-- public-site-metadata -->',()=>tags);
}

function coursePath(course) {
  return '/courses/'+course.id.replace(/^nptel-/,'');
}

function coursePage(shell, catalog, course) {
  const path = course ? coursePath(course) : '/courses';
  const title = course ? course.title+' | Margdarshak' : 'Vocational Skill Development Courses | Margdarshak';
  const description = course ? course.description :
    'Explore Margdarshak courses in programming, finance, databases and data science. Compare syllabi, lecture times and certificate requirements before enrolling.';
  const schema = course ? {
    '@type':'Course',url:origin+path,name:course.title,description,
    provider:{'@type':'Organization','@id':origin+'/#organization',name:brand,url:origin+'/'}
  } : {
    '@type':'ItemList',name:'Vocational Skill Development Courses',
    itemListElement:catalog.map((c,i)=>({'@type':'ListItem',position:i+1,name:c.title,url:origin+coursePath(c)}))
  };
  // The public outline and links work even before the interactive catalog loads.
  const list = course
    ? course.syllabus.map(u=>'<li><strong>'+escape(u.name)+'</strong> · '+escape(u.topic)+'</li>')
    : catalog.map(c=>'<li><a href="'+coursePath(c)+'">'+escape(c.title)+'</a></li>');
  const outline = '<main class="cp-public"><div class="cp"><header class="cp-heading">'+
    '<a href="/">Margdarshak</a> · <a href="/courses">Vocational skill development courses</a>'+
    '<h1>'+escape(course ? course.title : 'Explore Courses')+'</h1><p>'+escape(description)+'</p></header>'+
    '<section class="cp-heading"><h2>'+(course ? 'Course syllabus' : 'All courses')+'</h2>'+
    '<ol style="padding:1.25rem;line-height:1.8">'+list.join('')+'</ol></section></div></main>';
  return shell.replace(/<title>[^<]*<\/title>/,()=>metadata(path,title,description,[schema],false))
    .replace('<div id="root"></div>',()=>'<div id="root">'+outline+'</div>');
}

function discovery(app,catalog,infoSlugs) {
  const key = process.env.INDEXNOW_KEY?.trim();
  if (key && /^[a-zA-Z0-9-]{8,128}$/.test(key)) {
    app.get('/'+key+'.txt',(_req,res)=>res.set('X-Robots-Tag','noindex').type('text').send(key));
  }
  const paths=['/','/courses',...catalog.map(coursePath),...infoSlugs.map(slug=>'/'+slug)];
  const map='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
    paths.map(route=>'  <url><loc>'+escape(origin+route)+'</loc></url>').join('\n')+'\n</urlset>';
  app.get('/robots.txt',(_req,res)=>res.type('text').send('User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n'));
  app.get('/sitemap.xml',(_req,res)=>res.type('application/xml').send(map));
  // Crawlers must be able to fetch a URL to see noindex. QR links remain public.
  app.use(['/api','/uploads','/verify','/dashboard','/admin','/admin.html','/dashboard.html','/district',
    '/learner.html','/auth','/reset-password','/chat','/profile','/market','/badges','/roadmap','/analyze'],
    (_req,res,next)=>{res.set('X-Robots-Tag','noindex, nofollow');next();});
}
module.exports={home,metadata,coursePath,coursePage,discovery,operator,email};
