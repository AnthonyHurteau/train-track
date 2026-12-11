import { App } from 'aws-cdk-lib'
import { TrainTrackStack } from '../lib/train-track-stack.js'

const app = new App()
new TrainTrackStack(app, 'TrainTrack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' },
  // New AWS accounts have a concurrency quota of 10 and cannot reserve any.
  // Once your quota is raised, set e.g. `-c reservedConcurrency=5` to cap cost under abuse.
  reservedConcurrency: Number(app.node.tryGetContext('reservedConcurrency')) || undefined,
})
