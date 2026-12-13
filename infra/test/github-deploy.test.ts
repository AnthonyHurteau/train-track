import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { describe, expect, it } from 'vitest'
import { GitHubDeployStack } from '../lib/github-deploy-stack.js'

const env = { account: '123456789012', region: 'us-east-1' }
const template = (extra: Partial<ConstructorParameters<typeof GitHubDeployStack>[2]> = {}) =>
  Template.fromStack(new GitHubDeployStack(new App(), 'Test', { env, repo: 'me/train-track', ...extra }))

describe('GitHub deploy role', () => {
  it('only workflows on main of the one repository can assume it, through GitHub OIDC', () => {
    const t = template()
    t.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 1)
    t.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': 'repo:me/train-track:ref:refs/heads/main',
              },
            },
          }),
        ],
      },
      MaxSessionDuration: 3600,
    })
  })

  it('can do nothing but assume the CDK bootstrap roles', () => {
    const policies = Object.values(template().findResources('AWS::IAM::Policy'))
    expect(policies).toHaveLength(1)
    const statements = (policies[0]!.Properties.PolicyDocument.Statement as { Action: string; Resource: string }[])
    expect(statements).toEqual([
      expect.objectContaining({ Action: 'sts:AssumeRole', Effect: 'Allow', Resource: 'arn:aws:iam::123456789012:role/cdk-hnb659fds-*-123456789012-us-east-1' }),
    ])
  })

  it('reuses an OIDC provider that already exists', () => {
    const t = template({ existingProviderArn: 'arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com' })
    t.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 0)
  })
})
