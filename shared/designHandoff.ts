export const DESIGN_SOURCE_LABELS={sample:'Muestra de diagramación',manuscript:'Tripa completa para diagramar',synopsis:'Sinopsis de contraportada',coverPdf:'Portada aprobada en PDF',coverImage:'Imagen de portada aprobada'} as const;
export const DESIGN_DELIVERY_LABELS={cover:'Cubierta extendida',sample:'Muestra de diagramación',manuscript:'Tripa diagramada'} as const;
export type DesignInputSlot='sample'|'manuscript'|'synopsis';
export type DesignSourceSlot=keyof typeof DESIGN_SOURCE_LABELS;
export type DesignDeliverySlot=keyof typeof DESIGN_DELIVERY_LABELS;
export interface DesignStoredFile {driveFileId:string;revisionId:string;mimeType:string;name:string;uploadKey?:string}
export type DesignReviewSlot='cover'|'sample';
export interface DesignReviewVersion {versionId:string;approvalId:string;number:number;file:DesignStoredFile;status:'pending'|'approved'|'changes_requested'|'cancelled';feedback?:string;feedbackFile?:DesignStoredFile}
export interface DesignJourney {
 version:2;startedAt?:string;authorContinuedAt?:string;specialistContinuedAt?:string;
 validatorWelcomeAssignmentId?:string;validatorStartedAt?:string;
 reviews:Partial<Record<DesignReviewSlot,DesignReviewVersion[]>>;
 validatorWorkId?:string;validatorRequestedAt?:string;validatorRequestedBy?:string;validatorDueAt?:string;
 approvedFiles?:Partial<Record<DesignReviewSlot,DesignStoredFile>>;
 manuscriptVersions?:{number:number;file:DesignStoredFile;versionId:string;validationId:string}[];
}
export interface DesignApprovalMetadata {handoffId:string;slot:DesignReviewSlot}
export interface DesignHandoffView {
 id:string|null;title:string;ready:boolean;requirements:{label:string;satisfied:boolean}[];
 files:Partial<Record<DesignSourceSlot,{name:string;url:string}>>;
 deliveries:Partial<Record<DesignDeliverySlot,{name:string;url:string}>>;
 designerUrl:string|null;issuedAt:string|null;completedAt:string|null;
 stage?:'welcome'|'author_review'|'author_approved'|'validator_request'|'validator_assignment'|'manuscript_welcome'|'manuscript'|'complete';
 reviews?:Partial<Record<DesignReviewSlot,{number:number;name:string;status:string;feedback?:string;hasFeedbackFile:boolean}>>;
 history?:{slot:string;number:number;name:string;status:string}[];
 validator?:{name:string;assigned:boolean;started:boolean;status:string};
 designerStarted?:boolean;designerContinued?:boolean;specialistContinued?:boolean;
 manuscript?:{number:number;name:string;status:string;feedback?:string;hasFeedbackFile:boolean};
 slack?:{configured:boolean;destination:string|null;pending:number;inviteStatus?:'not_sent'|'pending'|'sent';inviteSentAt?:string|null};
 legacyPending?:boolean;
 designerId?:string|null;designerName?:string|null;
 authorName?:string|null;
}
