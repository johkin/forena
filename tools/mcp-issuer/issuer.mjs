import Provider, { errors } from 'oidc-provider';

import { parseScopes, scope } from './scopes.mjs';
export { scope } from './scopes.mjs';

function validRedirect(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('https://') || /[\s\\#*]/.test(uri)) return false;
  const url = URL.parse(uri);
  return !!url && !!url.hostname && !url.username && !url.password;
}

export function createIssuer({ origin, resource, scopes = [scope], redirect, jwks, cookieKeys, Adapter, findAccount, extraTokenClaims, loadExistingGrant, routes, interactions }) {
  if (!jwks?.keys?.length || !jwks.keys.every(k => k.d && k.kid && k.alg === 'RS256')
      || !cookieKeys?.length || !cookieKeys.every(k => typeof k === 'string' && k.length >= 32)
      || !Adapter || typeof findAccount !== 'function') {
    throw new Error('Persistent keys, adapter and account lookup are required');
  }
  if (new URL(resource).origin + '/api/mcp' !== resource) throw new Error('Invalid MCP resource');
  return new Provider(origin, {
    ...(routes && { routes }), ...(interactions && { interactions }),
    ...(extraTokenClaims && { extraTokenClaims }),
    ...(loadExistingGrant && { loadExistingGrant }),
    adapter: Adapter, jwks, cookies: { keys: cookieKeys }, findAccount,
    clients: [], scopes, responseTypes: ['code'],
    clientAuthMethods: ['none'], pkce: { required: () => true },
    clientDefaults: { scope: scopes.filter(item => item === scope || item === 'user.read' || item === 'user.write').join(' '), token_endpoint_auth_method: 'none' },
    extraClientMetadata: {
      properties: ['scope'],
      validator(_ctx, _key, _value, client) {
        if (!client.scope || !client.scope.split(' ').every(value => scopes.includes(value)) || client.application_type !== 'web'
            || !client.redirect_uris?.length || !client.redirect_uris.every(uri => validRedirect(uri) && (!redirect || uri === redirect))
            || client.grant_types.some(type => !['authorization_code', 'refresh_token'].includes(type))
            || !client.grant_types.includes('authorization_code')) {
          throw new errors.InvalidClientMetadata('Unsupported public MCP client configuration');
        }
      },
    },
    issueRefreshToken: (_ctx, client) => client.grantTypeAllowed('refresh_token'),
    rotateRefreshToken: true,
    ttl: { AccessToken: 300, AuthorizationCode: 60, Interaction: 600,
      Session: 3600, Grant: 86400, RefreshToken: 86400 },
    features: {
      devInteractions: { enabled: false }, userinfo: { enabled: false },
      registration: { enabled: true, issueRegistrationAccessToken: false },
      revocation: { enabled: true, allowedPolicy: (_ctx, client, token) => token.clientId === client.clientId },
      resourceIndicators: {
        enabled: true, defaultResource: () => resource, useGrantedResource: () => true,
        getResourceServerInfo(_ctx, requested) {
          if (requested !== resource) throw new errors.InvalidTarget();
          return { scope: scopes.join(' '), audience: requested, accessTokenFormat: 'jwt', accessTokenTTL: 300,
            jwt: { sign: { alg: 'RS256' } } };
        },
      },
    },
  });
}

// Called by the host only after authenticating the session and collecting approval.
export async function approveConsent(provider, req, res, resource, bindGrant, approvedScope = scope, supported) {
  const { prompt, params, session } = await provider.interactionDetails(req, res);
  const requested = parseScopes(params.scope, supported);
  const approved = parseScopes(approvedScope, supported);
  if (prompt.name !== 'consent' || !session?.accountId || !approved.length || !approved.every(item => requested.includes(item))
      || (params.resource !== undefined && params.resource !== resource)) {
    throw new Error('Interaction does not match the MCP consent');
  }
  const grant = new provider.Grant({ clientId: params.client_id, accountId: session.accountId });
  grant.addOIDCScope(approvedScope);
  grant.addResourceScope(resource, approvedScope);
  const declined = requested.filter(item => !approved.includes(item));
  if (declined.length) {
    grant.rejectOIDCScope(declined);
    grant.rejectResourceScope(resource, declined);
  }
  const grantId = await grant.save();
  if (bindGrant) await bindGrant(grantId);
  await provider.interactionFinished(req, res, { consent: { grantId } });
}
