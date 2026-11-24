import { Client, type Notification } from 'pg';
import { z } from 'zod';
import { env } from '../config/env.js';

const changeSchema=z.object({projectId:z.string().uuid().optional(),userId:z.string().uuid().optional(),authorId:z.string().uuid().optional()}).strict();
export type PortalChange=z.infer<typeof changeSchema>;
type Subscriber={change:(event:PortalChange)=>void;disconnect:()=>void};

// One dedicated LISTEN connection per app, shared by every authenticated stream.
// NOTIFY crosses API/worker process boundaries and is discarded on rollback.
export class AuthorPortalEvents {
 private client:Client|null=null;
 private ready:Promise<void>|null=null;
 private closed=false;
 private subscribers=new Set<Subscriber>();
 private receive=(notification:Notification)=>{
  if(notification.channel!=='panhouse_author_portal'||!notification.payload)return;
  let value:unknown;try{value=JSON.parse(notification.payload);}catch{return;}
  const parsed=changeSchema.safeParse(value);if(!parsed.success)return;
  for(const subscriber of this.subscribers)subscriber.change(parsed.data);
 };
 private lost(client:Client){
  if(this.client!==client)return;
  this.client=null;this.ready=null;
  for(const subscriber of [...this.subscribers])subscriber.disconnect();
  this.subscribers.clear();void client.end().catch(()=>{});
 }
 private async connect(){
  const client=new Client({connectionString:env.DATABASE_URL,application_name:'panhouse-author-events',connectionTimeoutMillis:5000});
  this.client=client;
  client.on('notification',this.receive);
  client.on('error',()=>this.lost(client));client.on('end',()=>this.lost(client));
  try{await client.connect();await client.query('LISTEN panhouse_author_portal');}
  catch(error){this.lost(client);throw error;}
  if(this.closed){await client.end();throw new Error('Event listener closed');}
 }
 async subscribe(subscriber:Subscriber){
  if(this.closed)throw new Error('Event listener closed');
  if(!this.ready)this.ready=this.connect();
  try{await this.ready;}catch(error){this.ready=null;throw error;}
  if(!this.client||this.closed)throw new Error('Event listener disconnected');
  this.subscribers.add(subscriber);return ()=>{this.subscribers.delete(subscriber);};
 }
 async close(){
  this.closed=true;
  for(const subscriber of [...this.subscribers])subscriber.disconnect();this.subscribers.clear();
  const client=this.client;this.client=null;this.ready=null;
  if(client)await client.end().catch(()=>{});
 }
}
