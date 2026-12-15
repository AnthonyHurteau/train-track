import { App } from 'aws-cdk-lib'
import { TrainTrackStack } from '../lib/train-track-stack.js'

function required(v: string | undefined, what: string): string {
  if (!v) throw new Error(`${what} is not set`)
  return v
}

const app = new App()
new TrainTrackStack(app, 'TrainTrack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' },
  // New AWS accounts have a concurrency quota of 10 and cannot reserve any.
  // Once your quota is raised, set e.g. `-c reservedConcurrency=5` to cap cost under abuse.
  reservedConcurrency: Number(app.node.tryGetContext('reservedConcurrency')) || undefined,
  // the built-in admin (GitHub secret ADMIN_USERNAME, or `-c adminUsername=…`): required, so a missing
  // secret fails the deploy rather than making a new, empty built-in admin
  adminUsername: required(process.env.ADMIN_USERNAME || app.node.tryGetContext('adminUsername'), 'ADMIN_USERNAME (the built-in admin; GitHub secret)'),
  // its first password, as an argon2id hash (GitHub secret ADMIN_PASSWORD_HASH); needed until it exists
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || undefined,
  // rest alerts: the VAPID private key (GitHub secret VAPID_PRIVATE_KEY, pnpm set-vapid-key); none = no alerts
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || undefined,
  // the monthly cost alert's address (GitHub secret BUDGET_EMAIL); none = no budget
  budgetEmail: process.env.BUDGET_EMAIL || undefined,
})
