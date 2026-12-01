import { Queue } from "bullmq";
import IORedis from "ioredis";
const connection=new IORedis(process.env.REDIS_URL??"redis://localhost:6379",{maxRetriesPerRequest:null});
export const pipelineQueue=new Queue("pipeline-runs",{connection});
export async function enqueuePipelineRun(pipelineId:string,workspaceId:string) {
 return pipelineQueue.add("execute",{pipelineId,workspaceId},{attempts:3,backoff:{type:"exponential",delay:5000},removeOnComplete:500,removeOnFail:1000});
}