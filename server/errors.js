// Central error handling. Translates internal database codes into safe, user-facing messages.
const { ApiError, DbError } = require('./supabase');

const MESSAGES = {
  forbidden: [403, 'You do not have permission to do that.'],
  not_found: [404, 'That item could not be found.'],
  invalid_transition: [409, 'That action is not allowed for the current status.'],
  exceeds_delegation_ceiling: [403, 'You cannot grant more access than you have yourself.'],
  cannot_change_own_grants: [403, 'You cannot change your own permissions.'],
  owner_protected: [403, 'The workspace owner is protected and cannot be changed this way.'],
  member_not_in_workspace: [400, 'That person is not an active member of this company.'],
  assignee_not_in_workspace: [400, 'Everyone you assign must be an active member of this company.'],
  not_a_conversation_member: [403, 'You are not a member of this conversation.'],
  workspace_mismatch: [403, 'That item belongs to a different company.'],
  task_status_is_derived: [400, 'Task status is updated automatically from each assignee.'],
  immutable_task_field: [400, 'That field cannot be changed.'],
  protected_profile_field: [400, 'That profile field cannot be changed.'],
  audit_logs_are_immutable: [403, 'Audit records cannot be changed.'],
  dependency_workspace_mismatch: [400, 'Dependencies must be within the same company.'],
  invalid_invite_code: [400, 'That invitation code is not valid, has expired, or has been revoked.'],
  company_name_required: [400, 'Enter a company name with at least two characters.'],
  invalid_progress: [400, 'Progress must be a whole number from 0 to 99.'],
  invalid_reason: [400, 'Please write a short reason (up to 500 characters).'],
  invalid_feedback: [400, 'Feedback can be up to 2000 characters.'],
  feedback_required: [400, 'Please explain what needs to change.'],
  invalid_priority: [400, 'Choose a valid priority.'],
  invalid_level: [400, 'Choose a valid permission level.'],
  invalid_permission: [400, 'Choose a valid permission.'],
  invalid_scope: [400, 'Choose a valid permission scope.'],
  invalid_department: [400, 'Choose a department from this company.'],
  invalid_job_title: [400, 'Choose a job title from this company.'],
  invalid_role: [400, 'Choose a valid role.'],
  invalid_status: [400, 'Choose a valid status.'],
  invalid_action: [400, 'That action is not supported.'],
  invalid_kind: [400, 'That conversation type is not supported.'],
  invalid_direct_conversation: [400, 'A direct conversation needs exactly one other person.'],
  invalid_group_size: [400, 'A group needs between 1 and 49 other people.'],
  too_many_assignees: [400, 'A task can have at most 50 assignees.'],
  invalid_assignee: [400, 'Choose a different person for this action.'],
  already_assigned: [400, 'That person is already assigned to this task.'],
  feedback_required_for_changes: [400, 'Please explain what needs to change.'],
  cannot_approve_own_work: [403, 'You cannot approve your own work.'],
  dependency_cycle: [400, 'That dependency would create a loop.'],
  invalid_template: [400, 'That template is not valid.'],
  dependencies_not_complete: [400, 'Finish the tasks this one depends on before starting it.'],
  // v1 additions (migration 003). Keys must not be substrings of earlier keys: mapDb matches by inclusion.
  email_not_verified: [403, 'Please confirm your email address before continuing.'],
  already_in_company: [403, 'This account already belongs to a company.'],
  role_name_invalid: [400, 'Role names must be 2 to 80 characters.'],
  role_description_invalid: [400, 'Role descriptions can be up to 500 characters.'],
  role_missing: [404, 'That role could not be found.'],
  custom_role_managers_only: [400, 'Custom roles can only be given to delegated managers.'],
};

function mapDb(err) {
  const code = err.dbCode || '';
  const msg = (err.dbMessage || '').trim();
  for (const key of Object.keys(MESSAGES)) {
    if (msg === key || msg.startsWith(key + ' ') || msg.includes(key)) return MESSAGES[key];
  }
  if (code === '42501') return [403, 'You do not have permission to do that.'];
  if (code === '23505') return [409, 'That already exists.'];
  if (code === '23514') return [400, 'One of the values is outside the allowed range.'];
  if (code === '22007' || code === '22008') return [400, 'Enter a real calendar date.'];
  if (code === '22P02' || code === '22003') return [400, 'One of the values has an invalid format.'];
  if (code === '23503') return [400, 'A referenced item no longer exists.'];
  if (code === '28000') return [401, 'Sign in required.'];
  if (code === 'P0002') return [404, 'That item could not be found.'];
  return [400, 'The request could not be completed.'];
}

function notFound(req, res) {
  res.status(404).json({ error: 'Not found.' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.' });
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  if (err instanceof DbError) {
    const [status, message] = mapDb(err);
    if (status >= 500) console.error(JSON.stringify({ requestId: req.requestId, category: 'database_upstream', code: String(err.dbCode || '').slice(0, 40), status }));
    return res.status(status).json({ error: message });
  }
  console.error(JSON.stringify({ requestId: req.requestId, category: 'unexpected_server_error', errorType: err && err.name ? String(err.name).slice(0, 40) : 'Error' }));
  res.status(500).json({ error: 'Something went wrong on the server.' });
}

module.exports = { notFound, errorHandler, mapDb };
