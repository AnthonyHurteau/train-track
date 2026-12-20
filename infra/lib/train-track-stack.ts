import { createECDH } from 'node:crypto'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ArnFormat, CfnOutput, CfnResource, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import type { Construct } from 'constructs'
import * as budgets from 'aws-cdk-lib/aws-budgets'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** The same rule as the API's usernames: 3 to 32 of a-z, 0-9, `.`, `_`, `-`, starting with a letter or digit. */
export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/

/** The uncompressed public point of a base64url P-256 private key, base64url (what browsers subscribe with). */
export function vapidPublicKey(privateKey: string): string {
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(Buffer.from(privateKey, 'base64url'))
  return ecdh.getPublicKey().toString('base64url')
}

export interface TrainTrackStackProps extends StackProps {
  /**
   * How many copies of each function may run at once (reserved concurrency): caps the bill under a flood.
   * Needs the account's quota ≥ total reserved + 100 (AWS keeps 100 unreserved); raised to 1000 in 2026-12.
   * API default 20; push worker default 20 (each rest holds one while it sleeps).
   */
  apiConcurrency?: number
  pushConcurrency?: number
  /**
   * The built-in admin, created at its first sign-in; it can't be demoted, disabled or deleted. Deployed
   * from the GitHub secret ADMIN_USERNAME (kept out of the repo). Must stay the name of the existing admin:
   * another one makes a new, empty built-in admin.
   */
  adminUsername: string
  /**
   * The argon2id hash of the admin's first password (the GitHub secret ADMIN_PASSWORD_HASH, made by
   * `pnpm set-admin-password`). The admin is created with it at its first sign-in (when no such account
   * exists), and must then change the password; after that it is ignored. Only a hash: it sits in the function's
   * configuration and the (private) template.
   */
  adminPasswordHash?: string
  /**
   * Rest alerts: the VAPID private key (the GitHub secret VAPID_PRIVATE_KEY, made by `pnpm set-vapid-key`).
   * Without it there is no push worker and the app offers no alerts.
   */
  vapidPrivateKey?: string
  /**
   * Where the monthly cost alert goes (the GitHub secret BUDGET_EMAIL; kept out of the repo). Without it,
   * no budget. AWS Budgets: the first two are free.
   */
  budgetEmail?: string
  /** The month's cost that alerts (actual or forecast), USD. Default 1. */
  budgetUsd?: number
  /** Overridable for tests; default to the real build outputs. */
  apiCodePath?: string
  pushCodePath?: string
  siteAssetPath?: string
}

export class TrainTrackStack extends Stack {
  constructor(scope: Construct, id: string, props: TrainTrackStackProps) {
    super(scope, id, props)
    const adminUsername = props.adminUsername
    if (!USERNAME.test(adminUsername)) throw new Error(`adminUsername "${adminUsername}": 3 to 32 of a-z, 0-9, '.', '_' or '-'`)
    if (props.adminPasswordHash !== undefined && !props.adminPasswordHash.startsWith('$argon2id$'))
      throw new Error('adminPasswordHash must be an argon2id hash (pnpm set-admin-password); never a password')
    const cap = (v: number | undefined, what: string) => {
      const n = v ?? 20
      if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error(`${what} must be a whole number from 1 to 100`)
      return n
    }
    const apiConcurrency = cap(props.apiConcurrency, 'apiConcurrency')
    const pushConcurrency = cap(props.pushConcurrency, 'pushConcurrency')

    // ── Data ────────────────────────────────────────────────────────────────
    const table = new dynamodb.TableV2(this, 'Table', {
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      timeToLiveAttribute: 'ttl',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    })

    // ── API ─────────────────────────────────────────────────────────────────
    const fn = new lambda.Function(this, 'Api', {
      runtime: lambda.Runtime.PROVIDED_AL2023,
      architecture: lambda.Architecture.ARM_64,
      handler: 'bootstrap',
      // Built by `pnpm build:api` (cargo lambda build --release --arm64).
      code: lambda.Code.fromAsset(props.apiCodePath ?? path.join(root, 'api/target/lambda/bootstrap')),
      memorySize: 512, // argon2 is CPU-bound; more memory = more CPU = faster logins
      timeout: Duration.seconds(10),
      // Lambda's own START/END/REPORT lines only at WARN: a flood of requests doesn't become a flood of
      // billed log ingestion. The API's own logs (JSON, tracing) are kept.
      loggingFormat: lambda.LoggingFormat.JSON,
      systemLogLevelV2: lambda.SystemLogLevel.WARN,
      reservedConcurrentExecutions: apiConcurrency,
      environment: {
        TABLE_NAME: table.tableName,
        ADMIN_USERNAME: adminUsername,
        ...(props.adminPasswordHash ? { ADMIN_PASSWORD_HASH: props.adminPasswordHash } : {}),
        RUST_LOG: 'info',
      },
      logGroup: new logs.LogGroup(this, 'ApiLogs', {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    })
    table.grantReadWriteData(fn)

    // ── Rest alerts ─────────────────────────────────────────────────────────
    // A worker per rest, invoked asynchronously by the API: it sleeps until the rest is over (checking
    // every 10 s that it still stands), then sends a Web Push. Sleeping at 128 MB costs ~1 GB-s per 8 s:
    // the free tier's 400k GB-s a month is tens of thousands of rests. EventBridge Scheduler would be
    // simpler but promises its timing only to the minute.
    let pushFn: lambda.Function | undefined
    if (props.vapidPrivateKey) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(props.vapidPrivateKey)) throw new Error('vapidPrivateKey must be a base64url P-256 key (pnpm set-vapid-key)')
      // A fixed name, so the API refers to it by name and ARN without a reference: the worker's contact
      // address is the site's URL, and the site depends on the API (a reference would make a cycle).
      const pushName = `${this.stackName}-push`
      pushFn = new lambda.Function(this, 'Push', {
        functionName: pushName,
        runtime: lambda.Runtime.PROVIDED_AL2023,
        architecture: lambda.Architecture.ARM_64,
        handler: 'push', // any name: the binary is `bootstrap`; this tells it apart from the API in tests
        // Built by `pnpm build:api` (the `push` bin).
        code: lambda.Code.fromAsset(props.pushCodePath ?? props.apiCodePath ?? path.join(root, 'api/target/lambda/push')),
        memorySize: 128,
        // An alarm is at most 14 min ahead (the API checks).
        timeout: Duration.minutes(15),
        // Over the cap, async invokes wait in Lambda's queue (dropped after a minute, below).
        reservedConcurrentExecutions: pushConcurrency,
        loggingFormat: lambda.LoggingFormat.JSON,
        systemLogLevelV2: lambda.SystemLogLevel.WARN,
        environment: {
          TABLE_NAME: table.tableName,
          VAPID_PRIVATE_KEY: props.vapidPrivateKey,
          RUST_LOG: 'info',
        },
        logGroup: new logs.LogGroup(this, 'PushLogs', {
          retention: logs.RetentionDays.ONE_MONTH,
          removalPolicy: RemovalPolicy.DESTROY,
        }),
      })
      // A late alert is useless: no retries, and drop it if it waited a minute in the queue.
      pushFn.configureAsyncInvoke({ retryAttempts: 0, maxEventAge: Duration.seconds(60) })
      // Least privilege: the worker reads the alarm and the devices, takes the alarm (an update of its token,
      // only if still its own), forgets gone devices.
      pushFn.addToRolePolicy(new iam.PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'],
        resources: [table.tableArn],
      }))
      fn.addToRolePolicy(new iam.PolicyStatement({
        actions: ['lambda:InvokeFunction'],
        resources: [this.formatArn({ service: 'lambda', resource: 'function', resourceName: pushName, arnFormat: ArnFormat.COLON_RESOURCE_NAME })],
      }))
      // The API only hands out the public key; the private one stays with the worker.
      fn.addEnvironment('VAPID_PUBLIC_KEY', vapidPublicKey(props.vapidPrivateKey))
      fn.addEnvironment('PUSH_FUNCTION', pushName)
    }

    // IAM auth: only CloudFront (signing via OAC) can invoke the URL.
    const fnUrl = fn.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM })

    // ── Static site ─────────────────────────────────────────────────────────
    const siteBucket = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    })

    // SPA routing at the edge: extensionless paths serve index.html. Using a function instead of
    // distribution-wide error responses keeps real API 403/404s intact.
    const spaRewrite = new cloudfront.Function(this, 'SpaRewrite', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        `function handler(event) {
  var r = event.request;
  if (r.uri.indexOf('.') === -1) r.uri = '/index.html';
  return r;
}`,
      ),
    })

    const headers = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      securityHeadersBehavior: {
        contentSecurityPolicy: {
          override: true,
          contentSecurityPolicy: [
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self' 'unsafe-inline'", // motion libraries set inline style attributes
            "img-src 'self' data: blob:",
            "font-src 'self'",
            "connect-src 'self'",
            "manifest-src 'self'",
            "worker-src 'self'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'self'",
            "frame-ancestors 'none'",
            'upgrade-insecure-requests',
          ].join('; '),
        },
        strictTransportSecurity: {
          override: true,
          accessControlMaxAge: Duration.days(730),
          includeSubdomains: true,
          preload: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { override: true, frameOption: cloudfront.HeadersFrameOption.DENY },
        referrerPolicy: { override: true, referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER },
      },
      customHeadersBehavior: {
        customHeaders: [
          { header: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()', override: true },
          { header: 'Cross-Origin-Opener-Policy', value: 'same-origin', override: true },
          { header: 'Cross-Origin-Resource-Policy', value: 'same-origin', override: true },
        ],
      },
      removeHeaders: ['Server'],
    })

    const distribution = new cloudfront.Distribution(this, 'Cdn', {
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100, // NA + EU edges only: cheapest
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: headers,
        compress: true,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: origins.FunctionUrlOrigin.withOriginAccessControl(fnUrl),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: headers,
        },
      },
    })

    // Caching, with the installable app (web/pwa/sw.js) in mind:
    // - assets/* have content hashes in their names: cached for a year everywhere. Never pruned, so a
    //   page (or service worker) from an earlier deploy can still load its lazy chunks; they are tiny.
    // - everything else (index.html, sw.js, the manifest, icons, theme-init.js) keeps its name across
    //   deploys: `no-cache` makes browsers revalidate on every load, and the deploy invalidates them at
    //   the edge (the job waits for it), so a new version is live the moment the deploy is green.
    // - sw.js goes last, on its own: a worker fetched mid-deploy must not precache the old index.html under
    //   the new build's name (an offline launch would load a shell whose chunks aren't cached).
    // The upload function (one for all three) logs to a group that keeps a month, as the functions' do.
    const site = s3deploy.Source.asset(props.siteAssetPath ?? path.join(root, 'web/dist'))
    const deployLogs = new logs.LogGroup(this, 'DeployLogs', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    })
    const hashedAssets = new s3deploy.BucketDeployment(this, 'DeployAssets', {
      sources: [site],
      destinationBucket: siteBucket,
      exclude: ['*'],
      include: ['assets/*'],
      prune: false,
      cacheControl: [s3deploy.CacheControl.fromString('public, max-age=31536000, immutable')],
      memoryLimit: 256,
      logGroup: deployLogs,
    })
    const shell = new s3deploy.BucketDeployment(this, 'DeploySite', {
      sources: [site],
      destinationBucket: siteBucket,
      exclude: ['assets/*', 'sw.js'], // also keeps prune off them
      cacheControl: [s3deploy.CacheControl.noCache()],
      distribution,
      distributionPaths: ['/*'], // one wildcard = one billed path (first 1,000 a month are free)
      memoryLimit: 256,
      logGroup: deployLogs,
    })
    shell.node.addDependency(hashedAssets) // the new index.html only goes live once its assets are there
    const worker = new s3deploy.BucketDeployment(this, 'DeployWorker', {
      sources: [site],
      destinationBucket: siteBucket,
      exclude: ['*'],
      include: ['sw.js'],
      prune: false,
      cacheControl: [s3deploy.CacheControl.noCache()],
      distribution,
      distributionPaths: ['/sw.js'], // a worker fetched between the shell's invalidation and this upload
      memoryLimit: 256,
      logGroup: deployLogs,
    })
    worker.node.addDependency(shell) // the new worker precaches the new shell, never the old one
    // The API first: a new shell may call a new route; an old shell (still open, or cached by the worker)
    // works with the new API.
    shell.node.addDependency(fn)
    if (pushFn) shell.node.addDependency(pushFn)

    // The bucket's auto-delete handler (a CDK provider, not a lambda.Function): its logs keep a month too.
    const autoDelete = this.node.tryFindChild('Custom::S3AutoDeleteObjectsCustomResourceProvider')?.node.tryFindChild('Handler')
    if (!(autoDelete instanceof CfnResource)) throw new Error('the auto-delete provider moved: give its handler a log group')
    const autoDeleteLogs = new logs.LogGroup(this, 'AutoDeleteLogs', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    })
    autoDelete.addPropertyOverride('LoggingConfig', { LogGroup: autoDeleteLogs.logGroupName })

    // VAPID `sub`: who push services can reach about these pushes; the app's own address.
    pushFn?.addEnvironment('PUSH_SUBJECT', `https://${distribution.distributionDomainName}`)

    // ── Cost alert ──────────────────────────────────────────────────────────
    // The target is under $0.05 a month: an email when the month is on its way past `budgetUsd` (a flood
    // of requests, say; there's no rate limit at the edge, WAF has a monthly fee).
    if (props.budgetEmail) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(props.budgetEmail)) throw new Error('budgetEmail must be an email address')
      const subscribers = [{ subscriptionType: 'EMAIL', address: props.budgetEmail }]
      const alert = (notificationType: 'ACTUAL' | 'FORECASTED') => ({
        notification: { notificationType, comparisonOperator: 'GREATER_THAN', threshold: 100, thresholdType: 'PERCENTAGE' },
        subscribers,
      })
      new budgets.CfnBudget(this, 'CostBudget', {
        budget: {
          budgetName: `${this.stackName}-monthly`,
          budgetType: 'COST',
          timeUnit: 'MONTHLY',
          budgetLimit: { amount: props.budgetUsd ?? 1, unit: 'USD' },
          // Real usage, before credits: promotional credits would otherwise hide a flood until they run out.
          costTypes: { includeCredit: false },
        },
        notificationsWithSubscribers: [alert('ACTUAL'), alert('FORECASTED')],
      })
    }

    new CfnOutput(this, 'Url', { value: `https://${distribution.distributionDomainName}` })
  }
}
