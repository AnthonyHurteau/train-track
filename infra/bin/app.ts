import { App } from 'aws-cdk-lib'
import { TrainTrackStack } from '../lib/train-track-stack.js'

function required(v: string | undefined, what: string): string {
  if (!v) throw new Error(`${what} is not set`)
  return v
}

const app = new App()
/** A context value as a number (absent = undefined); anything else reaches the stack's check and fails there. */
function contextNumber(key: string): number | undefined {
  const v = app.node.tryGetContext(key)
  return v === undefined ? undefined : Number(v === '' ? NaN : v)
}
new TrainTrackStack(app, 'TrainTrack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' },
  // Per-function caps on running copies (cost under abuse); default 20 each, override with `-c apiConcurrency=…`
  // / `-c pushConcurrency=…` (a typo fails the synth). Needs quota ≥ reserved + 100 (raised to 1000).
  apiConcurrency: contextNumber('apiConcurrency'),
  pushConcurrency: contextNumber('pushConcurrency'),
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
