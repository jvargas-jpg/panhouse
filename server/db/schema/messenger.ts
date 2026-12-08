import { bigint, bigserial, index, integer, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { proyectos } from './proyectos.js';
export const chatConversations=pgTable('chat_conversations',{
 id:uuid('id').primaryKey().defaultRandom(),authorUserId:uuid('author_user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),specialistUserId:uuid('specialist_user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 authorReadThrough:bigint('author_read_through',{mode:'number'}).notNull().default(0),specialistReadThrough:bigint('specialist_read_through',{mode:'number'}).notNull().default(0),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({pair:unique('chat_conversations_pair').on(t.authorUserId,t.specialistUserId),specialist:index('chat_conversations_specialist_idx').on(t.specialistUserId)}));
export const chatMessages=pgTable('chat_messages',{
 id:bigserial('id',{mode:'number'}).primaryKey(),conversationId:uuid('conversation_id').notNull().references(()=>chatConversations.id,{onDelete:'cascade'}),senderId:uuid('sender_id').notNull().references(()=>users.id,{onDelete:'cascade'}),clientKey:uuid('client_key').notNull(),text:text('text').notNull().default(''),sentAt:timestamp('sent_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({retry:unique('chat_messages_retry').on(t.conversationId,t.senderId,t.clientKey),page:index('chat_messages_page_idx').on(t.conversationId,t.id)}));
export const chatAttachments=pgTable('chat_attachments',{
 id:uuid('id').primaryKey().defaultRandom(),conversationId:uuid('conversation_id').notNull().references(()=>chatConversations.id,{onDelete:'cascade'}),uploaderId:uuid('uploader_id').notNull().references(()=>users.id,{onDelete:'cascade'}),messageId:bigint('message_id',{mode:'number'}).references(()=>chatMessages.id,{onDelete:'cascade'}),name:text('name').notNull(),mime:text('mime').notNull(),size:integer('size').notNull(),storageKey:uuid('storage_key').notNull().unique(),sha256:text('sha256').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({message:index('chat_attachments_message_idx').on(t.messageId)}));
export const chatPresence=pgTable('chat_presence',{
 userId:uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),clientId:uuid('client_id').notNull(),sessionId:uuid('session_id').notNull(),lastSeen:timestamp('last_seen',{withTimezone:true}).notNull().defaultNow(),
},t=>({pk:primaryKey({columns:[t.userId,t.clientId]}),recent:index('chat_presence_recent_idx').on(t.userId,t.lastSeen)}));
export const bookCovers=pgTable('book_covers',{
 driveUrl:text('drive_url'),
 id:uuid('id').primaryKey().defaultRandom(),projectId:uuid('project_id').notNull().references(()=>proyectos.id,{onDelete:'cascade'}),uploadedBy:uuid('uploaded_by').references(()=>users.id,{onDelete:'set null'}),approvalKey:text('approval_key').notNull(),name:text('name').notNull(),mime:text('mime').notNull(),size:integer('size').notNull(),storageKey:uuid('storage_key').notNull().unique(),sha256:text('sha256').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({project:index('book_covers_project_idx').on(t.projectId,t.createdAt)}));
