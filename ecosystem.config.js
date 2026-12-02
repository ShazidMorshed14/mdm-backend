module.exports = {
  apps: [
    {
      name: 'manush-mdm-backend',
      script: 'npm',
      args: 'run prod',
      autorestart: true,
      env_production: {
        TARGET_ENV: 'production',
        CONFIG_PATH: './configs/.env.production',
      },
    },
  ],
};
