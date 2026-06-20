/** Expo config — loads .env at startup so EXPO_PUBLIC_* vars are always fresh. */
const appJson = require("./app.json");

module.exports = {
  expo: {
    ...appJson.expo,
    extra: {
      ingestApiUrl: process.env.EXPO_PUBLIC_INGEST_API_URL ?? "",
      supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
      supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
    },
  },
};
