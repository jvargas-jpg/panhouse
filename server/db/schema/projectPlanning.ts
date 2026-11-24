import { index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { proyectos } from './proyectos.js';
import { workItems } from './workItems.js';
import type { TimingRule } from '../../../shared/projectPlanning.js';

// Factual clock segments, not workflow states or cached GAP. Completed rows are immutable through the domain writer.
export const planningTimeSegments=pgTable('planning_time_segments',{
 id:uuid('id').primaryKey().defaultRandom(),projectId:uuid('project_id').notNull().references(()=>proyectos.id,{onDelete:'cascade'}),
 activityKey:text('activity_key').notNull(),workItemId:uuid('work_item_id').references(()=>workItems.id,{onDelete:'set null'}),
 rule:jsonb('rule').$type<TimingRule>().notNull(),processId:text('process_id').notNull(),label:text('label').notNull(),
 startedAt:text('started_at'),completedAt:text('completed_at'),precision:text('precision').$type<'instant'|'day'>().notNull(),
 actorId:uuid('actor_id'),origin:text('origin').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({instance:unique('planning_time_segments_instance_unique').on(t.projectId,t.activityKey),project:index('planning_time_segments_project_idx').on(t.projectId)}));

// New versions affect future clocks; running/completed clocks retain their rule snapshot.
export const planningPolicies=pgTable('planning_policies',{
 id:uuid('id').primaryKey().defaultRandom(),serviceCode:text('service_code').notNull(),variant:text('variant').notNull().default(''),
 activityCode:text('activity_code').notNull(),version:integer('version').notNull(),rule:jsonb('rule').$type<TimingRule>().notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),createdBy:uuid('created_by'),
},t=>({versionKey:unique('planning_policies_version_unique').on(t.serviceCode,t.variant,t.activityCode,t.version)}));
