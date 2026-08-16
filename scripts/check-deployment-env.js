console.log(JSON.stringify({
  databaseUrl: Boolean(process.env.DATABASE_URL),
  sourceDatabaseUrl: Boolean(process.env.SOURCE_DATABASE_URL),
  neonProject: Boolean(process.env.NEON_PROJECT_ID),
  oidcToken: Boolean(process.env.VERCEL_OIDC_TOKEN)
}));
