import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { beforeAll, describe, expect, it } from 'vitest'
import { TrainTrackStack, vapidPublicKey } from '../lib/train-track-stack.js'

let t: Template

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
  const api = path.join(dir, 'api')
  const site = path.join(dir, 'site')
  fs.mkdirSync(api)
  fs.mkdirSync(site)
  fs.writeFileSync(path.join(api, 'bootstrap'), '')
  fs.writeFileSync(path.join(site, 'index.html'), '')
  const app = new App()
  const stack = new TrainTrackStack(app, 'Test', {
    env: { account: '123456789012', region: 'us-east-1' },
    adminUsername: 'coach',
    apiCodePath: api,
    siteAssetPath: site,
  })
  t = Template.fromStack(stack)
})

const apiFunction = () =>
  Object.entries(t.findResources('AWS::Lambda::Function', { Properties: { Handler: 'bootstrap' } }))[0]!

describe('API', () => {
  it('function URL requires IAM auth', () => {
    t.resourceCountIs('AWS::Lambda::Url', 1)
    t.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'AWS_IAM' })
  })

  it('only CloudFront may invoke the function URL', () => {
    const perms = t.findResources('AWS::Lambda::Permission', {
      Properties: { Action: 'lambda:InvokeFunctionUrl' },
    })
    const list = Object.values(perms)
    expect(list.length).toBeGreaterThan(0)
    for (const p of list) expect(p.Properties.Principal).toBe('cloudfront.amazonaws.com')
  })

  it("only this distribution may invoke it (SourceArn), on both permissions OAC needs", () => {
    const [distId] = Object.keys(t.findResources('AWS::CloudFront::Distribution'))
    const perms = Object.values(t.findResources('AWS::Lambda::Permission')).filter((p) => p.Properties.Principal === 'cloudfront.amazonaws.com')
    expect(perms.map((p) => p.Properties.Action).sort()).toEqual(['lambda:InvokeFunction', 'lambda:InvokeFunctionUrl'])
    for (const p of perms) {
      const arn = JSON.stringify(p.Properties.SourceArn)
      expect(arn, arn).toContain(distId)
      expect(arn).toMatch(/:distribution\//)
    }
  })

  it('lambda IAM is scoped to the table', () => {
    const [, fn] = apiFunction()
    const roleId = fn.Properties.Role['Fn::GetAtt'][0]
    const policies = Object.values(t.findResources('AWS::IAM::Policy')).filter((p) =>
      p.Properties.Roles.some((r: { Ref: string }) => r.Ref === roleId),
    )
    const statements = policies.flatMap((p) => p.Properties.PolicyDocument.Statement)
    expect(statements.length).toBeGreaterThan(0)
    for (const s of statements) {
      const resources = [s.Resource].flat()
      expect(resources).not.toContain('*')
      const actions = [s.Action].flat() as string[]
      expect(actions.every((a) => a.startsWith('dynamodb:')), actions.join()).toBe(true)
      expect(actions.some((a) => a.endsWith(':*'))).toBe(false)
      expect(JSON.stringify(resources)).toMatch(/Table/)
    }
  })

  it('never puts secrets in the environment', () => {
    const [, fn] = apiFunction()
    const env = fn.Properties.Environment.Variables
    expect(Object.keys(env).sort()).toEqual(['ADMIN_USERNAME', 'RUST_LOG', 'TABLE_NAME'])
    t.resourceCountIs('AWS::SSM::Parameter', 0)
  })

  it('takes the admin seed as a hash only, never a password', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
    fs.writeFileSync(path.join(dir, 'bootstrap'), '')
    const make = (adminPasswordHash: string) =>
      new TrainTrackStack(new App(), 'T', { env: { account: '123456789012', region: 'us-east-1' }, adminUsername: 'coach', apiCodePath: dir, siteAssetPath: dir, adminPasswordHash })
    const hash = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNo'
    const env = Object.values(Template.fromStack(make(hash)).findResources('AWS::Lambda::Function', { Properties: { Handler: 'bootstrap' } }))[0]!.Properties.Environment.Variables
    expect(env.ADMIN_PASSWORD_HASH).toBe(hash)
    expect(() => make('hunter2-my-password')).toThrow(/argon2id/)
  })

  it('names the built-in admin as told, and rejects a malformed name', () => {
    expect(apiFunction()[1].Properties.Environment.Variables.ADMIN_USERNAME).toBe('coach')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
    fs.writeFileSync(path.join(dir, 'bootstrap'), '')
    const make = (adminUsername: string) =>
      new TrainTrackStack(new App(), 'T', { env: { account: '123456789012', region: 'us-east-1' }, apiCodePath: dir, siteAssetPath: dir, adminUsername })
    const custom = Template.fromStack(make('sam.b'))
    expect(Object.values(custom.findResources('AWS::Lambda::Function', { Properties: { Handler: 'bootstrap' } }))[0]!.Properties.Environment.Variables.ADMIN_USERNAME).toBe('sam.b')
    for (const bad of ['Coach', 'ab', 'a b', '']) expect(() => make(bad), bad).toThrow(/adminUsername/)
  })
})

describe('rest alerts', () => {
  // RFC 8291 Appendix A's server key pair
  const PRIVATE = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
  const PUBLIC = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
  const make = (vapidPrivateKey?: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
    fs.writeFileSync(path.join(dir, 'bootstrap'), '')
    return Template.fromStack(new TrainTrackStack(new App(), 'T', { env: { account: '123456789012', region: 'us-east-1' }, adminUsername: 'coach', apiCodePath: dir, siteAssetPath: dir, vapidPrivateKey }))
  }
  const fnOf = (tpl: Template, handler: string) => Object.values(tpl.findResources('AWS::Lambda::Function', { Properties: { Handler: handler } }))[0]

  it('derives the public key browsers subscribe with', () => {
    expect(vapidPublicKey(PRIVATE)).toBe(PUBLIC)
  })

  it('no key: no worker, the API offers none', () => {
    expect(fnOf(t, 'push')).toBeUndefined()
    expect(apiFunction()[1].Properties.Environment.Variables.VAPID_PUBLIC_KEY).toBeUndefined()
  })

  it('a worker that sleeps cheaply, never retries, and alone holds the private key', () => {
    const tpl = make(PRIVATE)
    const push = fnOf(tpl, 'push')!.Properties
    expect(push).toMatchObject({ FunctionName: 'T-push', MemorySize: 128, Timeout: 900, Architectures: ['arm64'] })
    expect(push.Environment.Variables.VAPID_PRIVATE_KEY).toBe(PRIVATE)
    expect(JSON.stringify(push.Environment.Variables.PUSH_SUBJECT)).toMatch(/DomainName/)
    tpl.hasResourceProperties('AWS::Lambda::EventInvokeConfig', { MaximumRetryAttempts: 0, MaximumEventAgeInSeconds: 60 })
    const api = fnOf(tpl, 'bootstrap')!.Properties.Environment.Variables
    expect(api).toMatchObject({ VAPID_PUBLIC_KEY: PUBLIC, PUSH_FUNCTION: 'T-push' })
    expect(JSON.stringify(api)).not.toContain(PRIVATE)
    // the API may invoke it (by name: no reference, which would make a cycle with the site), and only it
    const apiRole = (fnOf(tpl, 'bootstrap')!.Properties.Role as { 'Fn::GetAtt': string[] })['Fn::GetAtt'][0]
    const statements = Object.values(tpl.findResources('AWS::IAM::Policy'))
      .filter((p) => JSON.stringify(p.Properties.Roles).includes(apiRole!))
      .flatMap((p) => p.Properties.PolicyDocument.Statement)
    const invoke = statements.filter((st: { Action: string | string[] }) => [st.Action].flat().some((a) => a.startsWith('lambda:')))
    expect(invoke).toEqual([
      expect.objectContaining({
        Action: 'lambda:InvokeFunction',
        Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':lambda:us-east-1:123456789012:function:T-push']] },
      }),
    ])
    // the rest: the table only
    for (const st of statements.filter((x: unknown) => !invoke.includes(x))) {
      expect([st.Action].flat().every((a: string) => a.startsWith('dynamodb:'))).toBe(true)
      expect(JSON.stringify(st.Resource)).toMatch(/Table/)
    }
  })

  it("the worker may only read, update and delete the table's items", () => {
    const tpl = make(PRIVATE)
    const pushRole = (fnOf(tpl, 'push')!.Properties.Role as { 'Fn::GetAtt': string[] })['Fn::GetAtt'][0]
    const policies = Object.values(tpl.findResources('AWS::IAM::Policy')).filter((p) => JSON.stringify(p.Properties.Roles).includes(pushRole!))
    const actions = policies.flatMap((p) => p.Properties.PolicyDocument.Statement.flatMap((st: { Action: string | string[] }) => [st.Action].flat()))
    expect(actions.filter((a) => a.startsWith('dynamodb:')).sort()).toEqual(['dynamodb:DeleteItem', 'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem'])
  })

  it("keeps Lambda's own per-request log lines out (a flood isn't billed log ingestion)", () => {
    const tpl = make(PRIVATE)
    for (const h of ['bootstrap', 'push']) expect(fnOf(tpl, h)!.Properties.LoggingConfig).toMatchObject({ LogFormat: 'JSON', SystemLogLevel: 'WARN' })
  })

  it('caps how many copies of each function run at once (cost under a flood)', () => {
    const tpl = make(PRIVATE)
    expect(fnOf(tpl, 'bootstrap')!.Properties.ReservedConcurrentExecutions).toBe(20)
    expect(fnOf(tpl, 'push')!.Properties.ReservedConcurrentExecutions).toBe(20)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
    fs.writeFileSync(path.join(dir, 'bootstrap'), '')
    const props = { env: { account: '123456789012', region: 'us-east-1' }, adminUsername: 'coach', apiCodePath: dir, siteAssetPath: dir, vapidPrivateKey: PRIVATE }
    const custom = Template.fromStack(new TrainTrackStack(new App(), 'T', { ...props, apiConcurrency: 5, pushConcurrency: 3 }))
    expect(fnOf(custom, 'bootstrap')!.Properties.ReservedConcurrentExecutions).toBe(5)
    expect(fnOf(custom, 'push')!.Properties.ReservedConcurrentExecutions).toBe(3)
    for (const bad of [0, 2.5, 101]) expect(() => new TrainTrackStack(new App(), 'T', { ...props, apiConcurrency: bad })).toThrow(/apiConcurrency/)
  })

  it('rejects a malformed key', () => {
    expect(() => make('not-a-key')).toThrow(/vapidPrivateKey/)
  })
})

describe('cost alert', () => {
  const make = (budgetEmail?: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
    fs.writeFileSync(path.join(dir, 'bootstrap'), '')
    return Template.fromStack(new TrainTrackStack(new App(), 'T', { env: { account: '123456789012', region: 'us-east-1' }, adminUsername: 'coach', apiCodePath: dir, siteAssetPath: dir, budgetEmail }))
  }

  it('none without an address', () => {
    t.resourceCountIs('AWS::Budgets::Budget', 0)
  })

  it('emails when the month is on its way past $1 of usage (actual or forecast, credits not counted)', () => {
    const tpl = make('me@example.com')
    const [b] = Object.values(tpl.findResources('AWS::Budgets::Budget'))
    expect(b!.Properties.Budget).toMatchObject({ BudgetType: 'COST', TimeUnit: 'MONTHLY', BudgetLimit: { Amount: 1, Unit: 'USD' } })
    // usage before credits: credits would hide a flood
    expect(b!.Properties.Budget.CostTypes).toEqual({ IncludeCredit: false })
    const n = b!.Properties.NotificationsWithSubscribers
    expect(n.map((x: { Notification: { NotificationType: string } }) => x.Notification.NotificationType).sort()).toEqual(['ACTUAL', 'FORECASTED'])
    expect(n[0].Subscribers).toEqual([{ SubscriptionType: 'EMAIL', Address: 'me@example.com' }])
    expect(() => make('not an email')).toThrow(/budgetEmail/)
  })
})

describe('logs', () => {
  it('every function logs to a group that keeps a month (none left to "never expire")', () => {
    const groups = t.findResources('AWS::Logs::LogGroup')
    for (const g of Object.values(groups)) expect(g.Properties.RetentionInDays).toBe(30)
    const named = (id: RegExp) => Object.keys(groups).some((k) => id.test(k))
    expect(named(/^ApiLogs/) && named(/^DeployLogs/) && named(/^AutoDeleteLogs/)).toBe(true)
    // every function, the CDK's own included (the uploads, the bucket's auto-delete), names its group
    for (const [id, fn] of Object.entries(t.findResources('AWS::Lambda::Function'))) {
      const group = fn.Properties.LoggingConfig?.LogGroup
      expect(group, id).toBeDefined()
      expect(Object.keys(groups).some((g) => JSON.stringify(group).includes(g)), `${id}: ${JSON.stringify(group)}`).toBe(true)
    }
  })

  it('the push worker too', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-infra-'))
    fs.writeFileSync(path.join(dir, 'bootstrap'), '')
    const tpl = Template.fromStack(new TrainTrackStack(new App(), 'T', { env: { account: '123456789012', region: 'us-east-1' }, adminUsername: 'coach', apiCodePath: dir, siteAssetPath: dir, vapidPrivateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }))
    const groups = tpl.findResources('AWS::Logs::LogGroup')
    const push = Object.entries(groups).find(([k]) => k.startsWith('PushLogs'))
    expect(push?.[1].Properties.RetentionInDays).toBe(30)
  })
})

describe('data', () => {
  it('table is retained, protected and backed up', () => {
    t.hasResource('AWS::DynamoDB::GlobalTable', {
      DeletionPolicy: 'Retain',
      Properties: Match.objectLike({
        TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
        // TableV2 sets these per replica.
        Replicas: [
          Match.objectLike({
            DeletionProtectionEnabled: true,
            PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
          }),
        ],
      }),
    })
  })
})

describe('static site', () => {
  it('bucket blocks all public access, encrypts and enforces TLS', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketEncryption: Match.anyValue(),
      OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
    })
    t.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
        ]),
      },
    })
  })

  it('uses origin access control for both S3 and Lambda origins', () => {
    const oacs = Object.values(t.findResources('AWS::CloudFront::OriginAccessControl'))
    const types = oacs.map((o) => o.Properties.OriginAccessControlConfig.OriginAccessControlOriginType).sort()
    expect(types).toEqual(['lambda', 's3'])
    for (const o of oacs) expect(o.Properties.OriginAccessControlConfig.SigningBehavior).toBe('always')
    const dist = Object.values(t.findResources('AWS::CloudFront::Distribution'))[0]!
    const origins = dist.Properties.DistributionConfig.Origins
    expect(origins).toHaveLength(2)
    for (const o of origins) expect(o.OriginAccessControlId).toBeDefined()
  })

  describe('deploy and caching (installable app)', () => {
    const deployments = () => Object.entries(t.findResources('Custom::CDKBucketDeployment'))
    const find = (pattern: RegExp) => deployments().find(([id]) => pattern.test(id))!

    it('hashed assets: cached for a year, never pruned (earlier pages still load their chunks)', () => {
      const [, assets] = find(/DeployAssets/)
      expect(assets.Properties.Include).toEqual(['assets/*'])
      expect(assets.Properties.Exclude).toEqual(['*'])
      expect(assets.Properties.Prune).toBe(false)
      expect(assets.Properties.SystemMetadata['cache-control']).toBe('public, max-age=31536000, immutable')
      expect(assets.Properties.DistributionId).toBeUndefined()
    })

    it('everything else: revalidated on every load, invalidated at the edge, after the assets', () => {
      const [assetsId] = find(/DeployAssets/)
      const [, shell] = find(/DeploySite/)
      expect(shell.Properties.Exclude).toEqual(['assets/*', 'sw.js'])
      expect(shell.Properties.Prune).not.toBe(false)
      expect(shell.Properties.SystemMetadata['cache-control']).toBe('no-cache')
      expect(shell.Properties.DistributionId).toBeDefined()
      expect(shell.Properties.DistributionPaths).toEqual(['/*'])
      expect(shell.Properties.WaitForDistributionInvalidation).not.toBe(false)
      expect([shell.DependsOn].flat().some((d: string) => d.startsWith(assetsId.slice(0, 12)))).toBe(true)
    })

    it('the service worker: alone, after the shell (it precaches the new index.html, never the old one)', () => {
      const [shellId, shell] = find(/DeploySite/)
      expect(shell.Properties.Exclude).toContain('sw.js') // and kept from its prune
      const [, worker] = find(/DeployWorker/)
      expect(worker.Properties).toMatchObject({ Include: ['sw.js'], Exclude: ['*'], Prune: false, DistributionPaths: ['/sw.js'] })
      expect(worker.Properties.SystemMetadata['cache-control']).toBe('no-cache')
      expect([worker.DependsOn].flat().some((d: string) => d.startsWith(shellId.slice(0, 12)))).toBe(true)
    })

    it('the API is updated before the shell (a new page may call a new route)', () => {
      const [, shell] = find(/DeploySite/)
      const [apiId] = apiFunction()
      expect([shell.DependsOn].flat()).toContain(apiId)
    })
  })
})

describe('CloudFront', () => {
  const config = () => Object.values(t.findResources('AWS::CloudFront::Distribution'))[0]!.Properties.DistributionConfig

  it('the API gets every viewer header but Host (Lambda OAC signs for the function URL host)', () => {
    const api = config().CacheBehaviors.find((b: { PathPattern: string }) => b.PathPattern === '/api/*')
    expect(api.OriginRequestPolicyId).toBe('b689b0a8-53d0-40ab-baf2-68738e2966ac') // Managed-AllViewerExceptHostHeader
    expect(api.AllowedMethods).toHaveLength(7)
  })

  it('the SPA rewrite runs on the site only, never on /api/*', () => {
    const c = config()
    expect(c.DefaultCacheBehavior.FunctionAssociations).toEqual([expect.objectContaining({ EventType: 'viewer-request' })])
    for (const b of c.CacheBehaviors) expect(b.FunctionAssociations, b.PathPattern).toBeUndefined()
  })

  it('serves HTTPS only and never caches the API', () => {
    const c = config()
    expect(c.DefaultCacheBehavior.ViewerProtocolPolicy).toBe('redirect-to-https')
    const api = c.CacheBehaviors.find((b: { PathPattern: string }) => b.PathPattern === '/api/*')
    expect(api.ViewerProtocolPolicy).toBe('https-only')
    expect(api.CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad') // Managed-CachingDisabled
  })

  it('every behavior gets the security headers policy', () => {
    const c = config()
    const ids = [c.DefaultCacheBehavior, ...c.CacheBehaviors].map((b) => JSON.stringify(b.ResponseHeadersPolicyId))
    expect(new Set(ids).size).toBe(1)
    expect(ids[0]).toContain('SecurityHeaders')
  })

  it('security headers: strict CSP, HSTS and friends', () => {
    const [policy] = Object.values(t.findResources('AWS::CloudFront::ResponseHeadersPolicy'))
    const cfg = policy!.Properties.ResponseHeadersPolicyConfig
    const sec = cfg.SecurityHeadersConfig

    const csp: string = sec.ContentSecurityPolicy.ContentSecurityPolicy
    const directives = Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d]))
    expect(directives['default-src']).toBe("default-src 'self'")
    expect(directives['script-src']).toBe("script-src 'self'") // no unsafe-inline / eval
    expect(directives['object-src']).toBe("object-src 'none'")
    expect(directives['base-uri']).toBe("base-uri 'none'")
    expect(directives['frame-ancestors']).toBe("frame-ancestors 'none'")
    expect(csp).not.toMatch(/unsafe-eval|\*/)
    expect(sec.ContentSecurityPolicy.Override).toBe(true)

    expect(sec.StrictTransportSecurity).toEqual({
      AccessControlMaxAgeSec: 730 * 24 * 3600,
      IncludeSubdomains: true,
      Preload: true,
      Override: true,
    })
    expect(sec.ContentTypeOptions.Override).toBe(true)
    expect(sec.FrameOptions.FrameOption).toBe('DENY')
    expect(sec.ReferrerPolicy.ReferrerPolicy).toBe('no-referrer')

    const custom = Object.fromEntries(
      cfg.CustomHeadersConfig.Items.map((h: { Header: string; Value: string }) => [h.Header, h.Value]),
    )
    expect(custom['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(custom['Permissions-Policy']).toContain('camera=()')
    expect(cfg.RemoveHeadersConfig.Items).toEqual([{ Header: 'Server' }])
  })
})
