const fs = require('fs');
const { execSync } = require('child_process');
const path = require('path');

const distServer = path.join(process.cwd(), 'dist', 'server.cjs');
const distHtml = path.join(process.cwd(), 'dist', 'index.html');

if (!fs.existsSync(distServer) || !fs.existsSync(distHtml)) {
  console.log('\n[AM Manager] Build artifacts not found in dist/. Running "npm run build" first...\n');
  try {
    execSync('npm run build', { stdio: 'inherit' });
    console.log('\n[AM Manager] Build completed successfully. Starting server...\n');
  } catch (error) {
    console.error('\n[AM Manager] Build failed. Please run "npm run build" manually to inspect errors.\n');
    process.exit(1);
  }
}
