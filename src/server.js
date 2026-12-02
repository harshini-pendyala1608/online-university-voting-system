const config = require('./config');
const { createApp } = require('./app');

const app = createApp();
app.listen(config.port, () => {
  console.log(`Online University Voting System running at http://localhost:${config.port}`);
});
