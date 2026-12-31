import { mutation, query, type QueryCtx } from './helpers/spaceServer';
import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { getAuthenticatedUser } from './auth';
import { resolveClinicMember } from './clinicTools';

/**
 * Note templates: text a clinician starts a clinical note from. A clinician's own ("user_physio"),
 * their clinic's (shared by the team, kept on Forms & letters) or Rehabify's ("system").
 * The content can carry SOAP sections: lines starting "S:", "O:", "A:", "T:" or "P:".
 *
 * Who may do what (4 Dec 2026, before the note editor started using them): anyone reads their own,
 * their clinic's and Rehabify's; clinic templates are changed by the clinic's team; system ones
 * by Rehabify admins only.
 */

const scopeValidator = v.union(v.literal('system'), v.literal('clinic'), v.literal('user_physio'));

/** The clinic the signed-in person works in, if any (owner, clinician or front desk). */
async function myClinicId(ctx: QueryCtx, user: Doc<'users'>): Promise<Id<'clinics'> | null> {
  const member = await resolveClinicMember(ctx, user);
  return member?.clinic._id ?? null;
}

async function assertCanChange(ctx: QueryCtx, user: Doc<'users'>, template: { scope: string; clinicId?: Id<'clinics'>; createdByUserId?: Id<'users'> }) {
  if (template.scope === 'system') {
    if (user.role !== 'admin') throw new ConvexError("Only Rehabify can change Rehabify's templates.");
    return;
  }
  if (template.scope === 'clinic') {
    if (!template.clinicId || (await myClinicId(ctx, user)) !== template.clinicId) throw new ConvexError("You can only change your own clinic's templates.");
    return;
  }
  if (template.createdByUserId !== user._id) throw new ConvexError('Not authorized to change this template');
}

function clean(title: string, content: string) {
  const t = title.trim();
  const c = content.trim();
  if (!t || t.length > 120) throw new ConvexError('Give the template a title.');
  if (!c || c.length > 8000) throw new ConvexError('Write the template (up to 8,000 characters).');
  return { title: t, content: c };
}

/**
 * Create a new notes template
 */
export const createTemplate = mutation({
  args: {
    title: v.string(),
    content: v.string(),
    category: v.optional(v.string()),
    scope: scopeValidator,
    clinicId: v.optional(v.id('clinics')),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);
    const clinicId = args.scope === 'clinic' ? (await myClinicId(ctx, user)) ?? undefined : undefined;
    if (args.scope === 'clinic' && (!clinicId || (args.clinicId && args.clinicId !== clinicId))) {
      throw new ConvexError("You can only add templates for your own clinic.");
    }
    await assertCanChange(ctx, user, { scope: args.scope, clinicId, createdByUserId: user._id });
    return await ctx.db.insert('notesTemplates', {
      ...clean(args.title, args.content),
      category: args.category,
      scope: args.scope,
      createdByUserId: user._id,
      clinicId,
      tags: args.tags || [],
    });
  },
});

/**
 * Get templates by scope and clinic/user
 */
export const getTemplates = query({
  args: {
    scope: scopeValidator,
    clinicId: v.optional(v.id('clinics')),
  },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);
    if (args.scope === 'system') {
      return await ctx.db.query('notesTemplates').withIndex('by_scope_and_clinic_id', (q) => q.eq('scope', 'system')).collect();
    }
    if (args.scope === 'clinic') {
      const clinicId = await myClinicId(ctx, user);
      if (!clinicId || (args.clinicId && args.clinicId !== clinicId)) return [];
      return await ctx.db.query('notesTemplates').withIndex('by_scope_and_clinic_id', (q) => q.eq('scope', 'clinic').eq('clinicId', clinicId)).collect();
    }
    return await ctx.db
      .query('notesTemplates')
      .withIndex('by_scope_and_created_by_user_id', (q) => q.eq('scope', 'user_physio').eq('createdByUserId', user._id))
      .collect();
  },
});

/** Every template the signed-in person can start a note from: their own, their clinic's, Rehabify's. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getAuthenticatedUser(ctx);
    const clinicId = await myClinicId(ctx, user);
    const [own, clinic, system] = await Promise.all([
      ctx.db.query('notesTemplates').withIndex('by_scope_and_created_by_user_id', (q) => q.eq('scope', 'user_physio').eq('createdByUserId', user._id)).collect(),
      clinicId ? ctx.db.query('notesTemplates').withIndex('by_scope_and_clinic_id', (q) => q.eq('scope', 'clinic').eq('clinicId', clinicId)).collect() : [],
      ctx.db.query('notesTemplates').withIndex('by_scope_and_clinic_id', (q) => q.eq('scope', 'system')).collect(),
    ]);
    const row = (t: Doc<'notesTemplates'>, source: 'mine' | 'clinic' | 'rehabify') => ({ _id: t._id, title: t.title, content: t.content, category: t.category ?? null, source });
    return [...own.map((t) => row(t, 'mine')), ...clinic.map((t) => row(t, 'clinic')), ...system.map((t) => row(t, 'rehabify'))];
  },
});

/** Save a template: a clinician's own, or their clinic's (clinic: true). */
export const saveMine = mutation({
  args: { templateId: v.optional(v.id('notesTemplates')), title: v.string(), content: v.string(), clinic: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);
    const values = clean(args.title, args.content);
    if (args.templateId) {
      const template = await ctx.db.get(args.templateId);
      if (!template) throw new ConvexError('Template not found');
      await assertCanChange(ctx, user, template);
      await ctx.db.patch(template._id, values);
      return { templateId: template._id };
    }
    const clinicId = args.clinic ? await myClinicId(ctx, user) : null;
    if (args.clinic && !clinicId) throw new ConvexError("You're not part of a clinic.");
    const templateId = await ctx.db.insert('notesTemplates', {
      ...values,
      scope: args.clinic ? 'clinic' : 'user_physio',
      createdByUserId: user._id,
      clinicId: clinicId ?? undefined,
      tags: [],
    });
    return { templateId };
  },
});

/**
 * Update an existing template
 */
export const updateTemplate = mutation({
  args: {
    templateId: v.id('notesTemplates'),
    title: v.optional(v.string()),
    content: v.optional(v.string()),
    category: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);
    const template = await ctx.db.get(args.templateId);
    if (!template) throw new ConvexError('Template not found');
    await assertCanChange(ctx, user, template);
    return await ctx.db.patch(args.templateId, {
      ...(args.title && { title: args.title.trim().slice(0, 120) }),
      ...(args.content && { content: args.content.trim().slice(0, 8000) }),
      ...(args.category && { category: args.category }),
      ...(args.tags && { tags: args.tags }),
    });
  },
});

/**
 * Delete a template
 */
export const deleteTemplate = mutation({
  args: {
    templateId: v.id('notesTemplates'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);
    const template = await ctx.db.get(args.templateId);
    if (!template) throw new ConvexError('Template not found');
    await assertCanChange(ctx, user, template);
    await ctx.db.delete(args.templateId);
    return { success: true };
  },
});
