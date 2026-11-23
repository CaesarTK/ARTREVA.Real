#!/usr/bin/env node

/**
 * Script to update API URLs in frontend files
 * Usage: node update-api-urls.js [production-url]
 * Example: node update-api-urls.js https://artreva.vercel.app
 */

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const productionURL = args[0];

if (!productionURL) {
  console.error('❌ Error: Please provide production URL');
  console.log('\n📖 Usage: node update-api-urls.js https://your-site.vercel.app');
  process.exit(1);
}

// Validate URL
try {
  new URL(productionURL);
} catch (e) {
  console.error('❌ Error: Invalid URL provided');
  process.exit(1);
}

const scriptsDir = path.join(__dirname, 'frontend', 'scripts');
const files = fs.readdirSync(scriptsDir).filter(f => f.endsWith('.js'));

console.log('\n🔧 Updating API URLs in frontend scripts...\n');

let updatedCount = 0;

files.forEach(file => {
  const filePath = path.join(scriptsDir, file);
  let content = fs.readFileSync(filePath, 'utf8');
  
  // Check if file has API_URL constant
  if (content.includes('const API_URL')) {
    // Replace hardcoded localhost URL with dynamic URL
    const oldPattern = /const API_URL = ['"]http:\/\/localhost:5000\/api['"];?/;
    const newCode = `const API_URL = window.location.hostname === 'localhost' 
  ? 'http://localhost:5000/api' 
  : '${productionURL}/api';`;
    
    if (oldPattern.test(content)) {
      content = content.replace(oldPattern, newCode);
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Updated: ${file}`);
      updatedCount++;
    }
  }
});

console.log(`\n✨ Done! Updated ${updatedCount} files.`);
console.log('\n📝 Next steps:');
console.log('1. Review the changes: git diff');
console.log('2. Commit: git add . && git commit -m "Update API URLs for production"');
console.log('3. Push: git push');
console.log('\n🚀 Vercel will auto-deploy your changes!\n');
