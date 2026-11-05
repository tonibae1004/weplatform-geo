const path = require('path');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));

module.exports = {
  PORT: Number(process.env.PORT || 3000),
  ADMIN_ID: process.env.ADMIN_ID || 'weplatform01',
  ADMIN_PW: process.env.ADMIN_PW || '63262653',
  SESSION_SECRET: process.env.SESSION_SECRET || 'weplatform-geo-dev-secret',
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
  PUBLIC_BASE_URL: (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
  DATA_DIR,
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads'),
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  CRAWL_MAX_PAGES: Number(process.env.CRAWL_MAX_PAGES || 15),
  CRAWL_TIMEOUT_MS: Number(process.env.CRAWL_TIMEOUT_MS || 12000),
  USER_AGENT: 'Mozilla/5.0 (compatible; WeplatformGEOBot/1.0; +https://weplatform-geo.com/bot)'
};
