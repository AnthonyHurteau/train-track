import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { describe, expect, it } from 'vitest'
import { GitHubDeployStack } from '../lib/github-deploy-stack.js'

const env = { account: '123456789012', region: 'us-east-1' }
const template = (extra: Partial<ConstructorParameters<typeof GitHubDeployStack>[2]> = {}) =>
  Template.fromStack(new GitHubDeployStack(new App(), 'Test', { env, repo: 'me/train-track', ...extra }))

describe('GitHub deploy role', () => {
  it('trusts the immutable subject form (owner@id/name@id)', () => {
    const t = Template.fromStack(new GitHubDeployStack(new App(), 'Imm', { env, repo: 'me@1/train-track@2' }))
    t.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Condition: { StringEquals: Match.objectLike({ 'token.actions.githubusercontent.com:sub':
                'repo:me@1/train-track@2:ref:refs/heads/main:job_workflow_ref:me/train-track/.github/workflows/deploy.yml@refs/heads/main' }) },
          }),
        ],
      },
    })
  })

  it('only the deploy workflow on main of the one repository can assume it, through GitHub OIDC', () => {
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
                // the full subject: another workflow on main (a comment bot, a schedule) has another job_workflow_ref
                'token.actions.githubusercontent.com:sub': 'repo:me/train-track:ref:refs/heads/main:job_workflow_ref:me/train-track/.github/workflows/deploy.yml@refs/heads/main',
              },
            },
          }),
        ],
      },
      MaxSessionDuration: 3600,
    })
  })

  it('can assume the CDK bootstrap roles, and otherwise only garbage collect the bootstrap asset bucket', () => {
    const policies = Object.values(template().findResources('AWS::IAM::Policy'))
    expect(policies).toHaveLength(1)
    type Statement = { Action: string | string[]; Resource: unknown; Effect: string }
    const statements = policies[0]!.Properties.PolicyDocument.Statement as Statement[]
    const actions = statements.flatMap((s) => (Array.isArray(s.Action) ? s.Action : [s.Action]))
    expect(statements.every((s) => s.Effect === 'Allow')).toBe(true)
    expect(statements).toContainEqual(expect.objectContaining({ Action: 'sts:AssumeRole', Resource: 'arn:aws:iam::123456789012:role/cdk-hnb659fds-*-123456789012-us-east-1' }))
    // nothing that writes outside the bucket, nothing on CloudFormation but reads
    for (const a of actions) expect(a, a).toMatch(/^(sts:AssumeRole|cloudformation:(List|Describe|Get)\w+|s3:\w+)$/)
    const bucket = 'arn:aws:s3:::cdk-hnb659fds-assets-123456789012-us-east-1'
    for (const s of statements.filter((s) => [s.Action].flat().some((a) => a.startsWith('s3:')))) {
      expect([s.Resource].flat().every((r) => r === bucket || r === `${bucket}/*`), JSON.stringify(s.Resource)).toBe(true)
    }
    expect(actions).toEqual(expect.arrayContaining(['s3:DeleteObject', 's3:PutObjectTagging', 'cloudformation:GetTemplate']))
  })

  it('trusts no wildcard subject (StringEquals only)', () => {
    const [role] = Object.values(template().findResources('AWS::IAM::Role', { Properties: { RoleName: 'train-track-github-deploy' } }))
    const [st] = role!.Properties.AssumeRolePolicyDocument.Statement
    expect(Object.keys(st.Condition)).toEqual(['StringEquals'])
  })

  it('another workflow file or branch can be named', () => {
    const t = template({ branch: 'release', workflow: 'me/train-track/.github/workflows/ship.yml' })
    const [role] = Object.values(t.findResources('AWS::IAM::Role', { Properties: { RoleName: 'train-track-github-deploy' } }))
    expect(role!.Properties.AssumeRolePolicyDocument.Statement[0].Condition.StringEquals['token.actions.githubusercontent.com:sub']).toBe(
      'repo:me/train-track:ref:refs/heads/release:job_workflow_ref:me/train-track/.github/workflows/ship.yml@refs/heads/release',
    )
  })

  it('reuses an OIDC provider that already exists', () => {
    const t = template({ existingProviderArn: 'arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com' })
    t.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 0)
  })
})
