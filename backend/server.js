
const { createApp } = require('./create-app');

const app = createApp();
const PORT = Number(process.env.PORT) || 3000;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Promo Code Manager API listening on http://localhost:${PORT} (${process.env.NODE_ENV || 'development'})`);
  });
}

module.exports = app;
