import {
  APPLY_WORKING_COPY,
  COPY_CONTENT,
  CREATE_CONTENT,
  CREATE_WORKING_COPY,
  DELETE_CONTENT,
  MOVE_CONTENT,
  REMOVE_WORKING_COPY,
  REVERT_HISTORY,
  REVERT_TRANSACTIONS,
  TRANSITION_WORKFLOW,
  UPDATE_CONTENT,
} from '@plone/volto/constants/ActionTypes';

export const GET_GLOSSARY_TOOLTIP_TERMS = 'GET_GLOSSARY_TOOLTIP_TERMS';
export const GET_GLOSSARY_TERMS = 'GET_GLOSSARY_TERMS';

/**
 * Volto's actions that write content. Their success can change which terms
 * exist, what they say, or which of them the backend returns to this user
 * (the review state decides that). Ordering, sharing, locks, translations
 * and relations change none of it.
 */
export const CONTENT_WRITES: readonly string[] = [
  CREATE_CONTENT,
  UPDATE_CONTENT,
  DELETE_CONTENT,
  COPY_CONTENT,
  MOVE_CONTENT,
  TRANSITION_WORKFLOW,
  REVERT_HISTORY,
  REVERT_TRANSACTIONS,
  CREATE_WORKING_COPY,
  APPLY_WORKING_COPY,
  REMOVE_WORKING_COPY,
];
