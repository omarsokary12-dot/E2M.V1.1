// E2M entry point. Run with: npm start (node server.js)
'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { validateStartupConfig } = require('./server/config');
validateStartupConfig();
const { createApp } = require('./server/app');
const port = Number(process.env.PORT) || 3000;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
createApp().listen(port, () => {
  console.log(`E2M listening on configured port ${port}.`);
});
