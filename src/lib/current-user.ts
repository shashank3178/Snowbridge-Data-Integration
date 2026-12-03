import {auth0} from "@/lib/auth0";import {db} from "@/lib/db";
/** Resolve Auth0 identity to a Snowbridge user record. */
export async function getCurrentUser(){
 const session=await auth0.getSession();const identity=session?.user;
 if(!identity?.sub||typeof identity.email!=="string")return null;
 return db.user.upsert({where:{auth0Id:identity.sub},create:{auth0Id:identity.sub,email:identity.email,name:typeof identity.name==="string"?identity.name:null,avatarUrl:typeof identity.picture==="string"?identity.picture:null},update:{email:identity.email,name:typeof identity.name==="string"?identity.name:null,avatarUrl:typeof identity.picture==="string"?identity.picture:null}});
}