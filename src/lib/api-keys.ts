import {createHash,randomBytes} from "node:crypto";import {db} from "@/lib/db";
const hashToken=(token:string)=>createHash("sha256").update(token).digest("hex");
export async function issueApiKey(workspaceId:string,name:string,expiresAt?:Date){
 const token=`sb_live_${randomBytes(32).toString("base64url")}`;const prefix=token.slice(0,15);
 const key=await db.apiKey.create({data:{workspaceId,name,prefix,hash:hashToken(token),expiresAt:expiresAt??null},select:{id:true,name:true,prefix:true,expiresAt:true,createdAt:true}});
 return {key,token};
}
export async function listApiKeys(workspaceId:string){
 return db.apiKey.findMany({where:{workspaceId},select:{id:true,name:true,prefix:true,lastUsedAt:true,expiresAt:true,revokedAt:true,createdAt:true},orderBy:{createdAt:"desc"}});
}
export async function revokeApiKey(workspaceId:string,keyId:string){
 const result=await db.apiKey.updateMany({where:{id:keyId,workspaceId,revokedAt:null},data:{revokedAt:new Date()}});
 return result.count===1;
}
export async function authenticateApiKey(token:string){
 if(!token.startsWith("sb_live_"))return null;
 const key=await db.apiKey.findUnique({where:{hash:hashToken(token)},select:{id:true,workspaceId:true,expiresAt:true,revokedAt:true}});
 if(!key||key.revokedAt||(key.expiresAt&&key.expiresAt<=new Date()))return null;
 await db.apiKey.update({where:{id:key.id},data:{lastUsedAt:new Date()}});
 return {keyId:key.id,workspaceId:key.workspaceId};
}