import {jsonb,pgTable,text,timestamp,uuid} from 'drizzle-orm/pg-core';
import {proyectos} from './proyectos.js';
import {direccionesCreativas} from './direccionCreativa.js';
import {correcciones} from './correcciones.js';
import {disenos} from './diseno.js';
import type {DesignSourceSlot,DesignStoredFile,DesignDeliverySlot,DesignJourney} from '../../../shared/designHandoff.js';
export const designContacts=pgTable('design_contacts',{id:uuid('id').primaryKey().defaultRandom(),name:text('name').notNull().unique(),slackUserId:text('slack_user_id'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()});
export const designHandoffs=pgTable('design_handoffs',{
 id:uuid('id').primaryKey().defaultRandom(),projectId:uuid('project_id').notNull().unique().references(()=>proyectos.id,{onDelete:'cascade'}),
 creativeId:uuid('creative_id').notNull().references(()=>direccionesCreativas.id),correctionId:uuid('correction_id').notNull().references(()=>correcciones.id),
 linkNonce:text('link_nonce').notNull(),approvalKey:text('approval_key').notNull(),
 sources:jsonb('sources').$type<Partial<Record<DesignSourceSlot,DesignStoredFile>>>().notNull().default({}),
 deliveries:jsonb('deliveries').$type<Partial<Record<DesignDeliverySlot,DesignStoredFile>>>().notNull().default({}),
 journey:jsonb('journey').$type<DesignJourney>(),slackDestination:text('slack_destination'),designerId:uuid('designer_id').references(()=>designContacts.id),
 coverDesignId:uuid('cover_design_id').references(()=>disenos.id),layoutDesignId:uuid('layout_design_id').references(()=>disenos.id),sampleDesignId:uuid('sample_design_id').references(()=>disenos.id),
 issuedAt:timestamp('issued_at',{withTimezone:true}),completedAt:timestamp('completed_at',{withTimezone:true}),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
});
