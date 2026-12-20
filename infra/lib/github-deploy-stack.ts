import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib'
import type { Construct } from 'constructs'
import * as iam from 'aws-cdk-lib/aws-iam'

export interface GitHubDeployStackProps extends StackProps {
  /**
   * The repository allowed to deploy, as GitHub writes it in the OIDC subject after `repo:`. Repositories
   * with immutable subjects (GitHub's default now) use `owner@<owner id>/name@<repo id>`; see
   * `gh api repos/<owner>/<name>/actions/oidc/customization/sub` (`sub_claim_prefix`).
   */
  repo: string
  /** The only branch whose workflows may assume the role. */
  branch?: string
  /**
   * The one workflow file whose jobs may assume the role (`job_workflow_ref`), as `owner/name/<path>`. Default:
   * `<repo without its @ids>/.github/workflows/deploy.yml`.
   */
  workflow?: string
  /** CDK bootstrap qualifier (the default unless bootstrapped with `--qualifier`). */
  qualifier?: string
  /** Reuse an OIDC provider for GitHub that already exists in the account (one per account). */
  existingProviderArn?: string
}

/**
 * The OIDC subject the role trusts: the deploy workflow's jobs on `branch`, nothing else. Needs the
 * repository's subject customized (once, by the owner) to these claims, in this order:
 * `gh api -X PUT repos/<owner>/<name>/actions/oidc/customization/sub -F use_default=false
 *  -f 'include_claim_keys[]=repo' -f 'include_claim_keys[]=context' -f 'include_claim_keys[]=job_workflow_ref'`.
 * The default subject (`repo:…:ref:refs/heads/main`) is the same for every workflow run on main: a workflow
 * started by an issue comment, `pull_request_target`, `workflow_run` or a schedule could assume the role.
 */
export function deploySubject(repo: string, branch: string, workflow: string): string {
  const ref = `refs/heads/${branch}`
  return `repo:${repo}:ref:${ref}:job_workflow_ref:${workflow}@${ref}`
}

/**
 * Lets GitHub Actions deploy without stored AWS keys: GitHub's OIDC provider, and a role that only
 * the deploy workflow's jobs on `branch` of `repo` can assume (`deploySubject`). The role assumes the CDK bootstrap roles (deploy, publish
 * assets, look up), which hold the deploy permissions. Besides that it may only run `cdk gc` on S3, which
 * uses the caller's own credentials: read the stacks' templates, and tag and delete objects in the
 * bootstrap asset bucket. Deployed once by hand (`pnpm --filter infra deploy:github`); the workflow then
 * deploys `TrainTrack`.
 */
export class GitHubDeployStack extends Stack {
  readonly role: iam.Role

  constructor(scope: Construct, id: string, props: GitHubDeployStackProps) {
    super(scope, id, props)
    const branch = props.branch ?? 'main'
    const qualifier = props.qualifier ?? 'hnb659fds'
    const workflow = props.workflow ?? `${props.repo.replace(/@\d+/g, '')}/.github/workflows/deploy.yml`

    const provider = props.existingProviderArn
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(this, 'GitHubOidc', props.existingProviderArn)
      : new iam.OpenIdConnectProvider(this, 'GitHubOidc', {
          url: 'https://token.actions.githubusercontent.com',
          clientIds: ['sts.amazonaws.com'],
        })

    this.role = new iam.Role(this, 'DeployRole', {
      roleName: 'train-track-github-deploy',
      description: `GitHub Actions deploys of ${props.repo} (${workflow} on ${branch} only)`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': deploySubject(props.repo, branch, workflow),
        },
      }),
    })
    this.role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-${qualifier}-*-${this.account}-${this.region}`],
      }),
    )

    // `cdk gc --type s3`: which assets the stacks still use (every stack's template, and the bootstrap
    // stack for the bucket's name), then tag the unused ones and delete those unused for long enough
    this.role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['cloudformation:ListStacks', 'cloudformation:DescribeStacks', 'cloudformation:GetTemplate', 'cloudformation:GetTemplateSummary'],
        resources: ['*'],
      }),
    )
    const bucket = `arn:aws:s3:::cdk-${qualifier}-assets-${this.account}-${this.region}`
    this.role.addToPolicy(new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [bucket] }))
    this.role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObjectTagging', 's3:PutObjectTagging', 's3:DeleteObjectTagging', 's3:DeleteObject'],
        resources: [`${bucket}/*`],
      }),
    )

    new CfnOutput(this, 'DeployRoleArn', {
      value: this.role.roleArn,
      description: 'Set as the repository secret AWS_DEPLOY_ROLE_ARN',
    })
  }
}
