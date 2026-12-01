import { Auth0Client } from "@auth0/nextjs-auth0/server";
/** Auth0 SDK owns the OIDC flow and secure session cookie handling. */
export const auth0 = new Auth0Client();