const fs=require('node:fs');
const path=require('node:path');

// The serverless function cannot rely on the static site or on dynamically
// resolved font package paths. Collect just the files used by the PDF.
function sourceAssets(){
  return {
    logo:fs.readFileSync(path.join(__dirname,'..','public','assets','margdarshak-brand.png')),
    normal:fs.readFileSync(require.resolve('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff')),
    bold:fs.readFileSync(require.resolve('@fontsource/noto-sans/files/noto-sans-latin-600-normal.woff')),
    serif:fs.readFileSync(require.resolve('@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff')),
    indic:fs.readFileSync(require.resolve('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-600-normal.woff'))
  };
}

function bundle(){
  const encoded=Object.fromEntries(Object.entries(sourceAssets()).map(([k,v])=>[k,v.toString('base64')]));
  fs.writeFileSync(path.join(__dirname,'..','courses','receipt-assets.json'),JSON.stringify(encoded));
}
module.exports={bundle,sourceAssets};
