import {Auth0Client} from "@auth0/nextjs-auth0/server";
/** Auth0 SDK manages OIDC redirects and secure session cookies. */
export const auth0=new Auth0Client();