import { App } from 'aws-cdk-lib'
import { TrainTrackStack } from '../lib/train-track-stack.js'

const app = new App()
new TrainTrackStack(app, 'TrainTrack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' },
  // New AWS accounts have a concurrency quota of 10 and cannot reserve any.
  // Once your quota is raised, set e.g. `-c reservedConcurrency=5` to cap cost under abuse.
  reservedConcurrency: Number(app.node.tryGetContext('reservedConcurrency')) || undefined,
  // the built-in admin, created on first boot; another name: `-c adminUsername=…`
  adminUsername: app.node.tryGetContext('adminUsername') ?? 'anthony',
  // its first password, as an argon2id hash (GitHub secret ADMIN_PASSWORD_HASH); needed until it exists
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || undefined,
  // rest alerts: the VAPID private key (GitHub secret VAPID_PRIVATE_KEY, pnpm set-vapid-key); none = no alerts
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || undefined,
  // the monthly cost alert's address (GitHub secret BUDGET_EMAIL); none = no budget
  budgetEmail: process.env.BUDGET_EMAIL || undefined,
})
