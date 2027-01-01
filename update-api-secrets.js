const fs = require('fs');
const code = fs.readFileSync('src/routes/api.ts', 'utf-8');

const newRoute = `
// Secrets Management Route
router.get('/secrets', requireAuth, (req: any, res: any) => {
  if (req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Forbidden: Super Admin only' });
  }
  try {
    const envPath = path.join(process.cwd(), '.env');
    let envContent = '';
    if (fs.existsSync(envPath)) {
      envContent = fs.readFileSync(envPath, 'utf-8');
    }
    res.json({ secrets: envContent });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/secrets', requireAuth, (req: any, res: any) => {
  if (req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Forbidden: Super Admin only' });
  }
  try {
    const { secrets } = req.body;
    if (typeof secrets !== 'string') {
      return res.status(400).json({ error: 'Invalid payload' });
    }
    const envPath = path.join(process.cwd(), '.env');
    fs.writeFileSync(envPath, secrets, 'utf-8');
    res.json({ success: true, message: 'Secrets updated' });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});
`;

if (!code.includes('/secrets')) {
  const updatedCode = code.replace(
    "// Ensure uploads directory exists", 
    newRoute + "\n// Ensure uploads directory exists"
  );
  fs.writeFileSync('src/routes/api.ts', updatedCode, 'utf-8');
  console.log("Updated api.ts with secrets routes");
}
