import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib'
import type { Construct } from 'constructs'
import * as iam from 'aws-cdk-lib/aws-iam'

export interface GitHubDeployStackProps extends StackProps {
  /** `owner/name` of the repository allowed to deploy. */
  repo: string
  /** The only branch whose workflows may assume the role. */
  branch?: string
  /** CDK bootstrap qualifier (the default unless bootstrapped with `--qualifier`). */
  qualifier?: string
  /** Reuse an OIDC provider for GitHub that already exists in the account (one per account). */
  existingProviderArn?: string
}

/**
 * Lets GitHub Actions deploy without stored AWS keys: GitHub's OIDC provider, and a role that only
 * workflows on `branch` of `repo` can assume. The role can do one thing: assume the CDK bootstrap roles
 * (deploy, publish assets, look up), which hold the actual permissions. Deployed once by hand
 * (`npx cdk deploy TrainTrackGitHub`); the workflow then deploys `TrainTrack`.
 */
export class GitHubDeployStack extends Stack {
  readonly role: iam.Role

  constructor(scope: Construct, id: string, props: GitHubDeployStackProps) {
    super(scope, id, props)
    const branch = props.branch ?? 'main'
    const qualifier = props.qualifier ?? 'hnb659fds'

    const provider = props.existingProviderArn
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(this, 'GitHubOidc', props.existingProviderArn)
      : new iam.OpenIdConnectProvider(this, 'GitHubOidc', {
          url: 'https://token.actions.githubusercontent.com',
          clientIds: ['sts.amazonaws.com'],
        })

    this.role = new iam.Role(this, 'DeployRole', {
      roleName: 'train-track-github-deploy',
      description: `GitHub Actions deploys of ${props.repo} (${branch} only)`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': `repo:${props.repo}:ref:refs/heads/${branch}`,
        },
      }),
    })
    this.role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-${qualifier}-*-${this.account}-${this.region}`],
      }),
    )

    new CfnOutput(this, 'DeployRoleArn', {
      value: this.role.roleArn,
      description: 'Set as the repository variable AWS_DEPLOY_ROLE_ARN',
    })
  }
}
