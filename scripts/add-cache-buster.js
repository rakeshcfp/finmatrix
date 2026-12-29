const fs = require('fs');
const path = require('path');

function getHtmlFiles(dir) {
  let results = [];
  const list = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of list) {
    if (item.name === 'node_modules' || item.name === '.git' || item.name === 'dist') continue;
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      results = results.concat(getHtmlFiles(fullPath));
    } else if (item.name.endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results;
}

const htmlFiles = getHtmlFiles(path.resolve(__dirname, '..'));
let updatedCount = 0;

for (const f of htmlFiles) {
  let content = fs.readFileSync(f, 'utf8');
  let newContent = content;
  
  // Replace CSS cache-busters with ?v=20261230_4
  newContent = newContent.replace(/href="\/css\/style\.css(\?[^"]*)?"/g, 'href="/css/style.css?v=20261230_4"');
  newContent = newContent.replace(/href="css\/style\.css(\?[^"]*)?"/g, 'href="/css/style.css?v=20261230_4"');
  newContent = newContent.replace(/href="\/css\/blog\.css(\?[^"]*)?"/g, 'href="/css/blog.css?v=20261230_4"');
  newContent = newContent.replace(/href="css\/blog\.css(\?[^"]*)?"/g, 'href="/css/blog.css?v=20261230_4"');
  newContent = newContent.replace(/href="\/styles\.css(\?[^"]*)?"/g, 'href="/styles.css?v=20261230_4"');

  // Upgrade fonts to Fraunces + Plus Jakarta Sans + IBM Plex Mono
  newContent = newContent.replace(
    /https:\/\/fonts\.googleapis\.com\/css2\?family=Space\+Mono[^"']+/g,
    'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap'
  );

  // Default new page loads to crisp alabaster Light Mode
  newContent = newContent.replace(/<html lang="en" data-theme="dark">/g, '<html lang="en" data-theme="light">');
  newContent = newContent.replace(/<meta name="theme-color" content="#0d1117">/g, '<meta name="theme-color" content="#0b1f33">');

  // Keep friendly hamburger menu icon across pages
  newContent = newContent.replace(/<button class="menu-btn" onclick="toggleMobileMenu\(\)">Menu<\/button>/g, '<button class="menu-btn" onclick="toggleMobileMenu()">☰ Menu</button>');

  if (newContent !== content) {
    fs.writeFileSync(f, newContent, 'utf8');
    updatedCount++;
  }
}

console.log(`Updated theme, fonts & cache-buster in ${updatedCount} HTML files.`);
