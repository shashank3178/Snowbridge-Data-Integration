import {Prisma} from "@prisma/client";import {db} from "@/lib/db";
export async function recordUsage(input:{workspaceId:string;metric:string;quantity:bigint;periodStart:Date;idempotencyKey:string;metadata?:Record<string,unknown>}){
 return db.usageRecord.upsert({where:{idempotencyKey:input.idempotencyKey},create:{...input,metadata:input.metadata as Prisma.InputJsonValue|undefined},update:{}});
}
export async function getUsage(workspaceId:string,periodStart:Date){
 const records=await db.usageRecord.groupBy({by:["metric"],where:{workspaceId,periodStart},_sum:{quantity:true}});
 return Object.fromEntries(records.map(r=>[r.metric,(r._sum.quantity??0n).toString()]));
}