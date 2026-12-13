// Extends app.json. EXPO_WEB_BASE_URL is set only when building the browser version for the online
// demo (deploy/vercel/build.mjs), which is served under /app/; the phone app is built exactly as before.
module.exports = ({ config }) => {
  const baseUrl = process.env.EXPO_WEB_BASE_URL;
  return baseUrl ? { ...config, experiments: { ...config.experiments, baseUrl } } : config;
};
