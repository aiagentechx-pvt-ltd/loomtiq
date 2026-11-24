import { DBOS } from '@dbos-inc/dbos-sdk';

/**
 * The only door to the workflow library. Modules import these, never the
 * DBOS packages. Register workflows and steps inside the `register` callback
 * of `startJobs`.
 */

export const registerWorkflow: typeof DBOS.registerWorkflow = (fn, config) =>
  DBOS.registerWorkflow(fn, config);

export const registerStep: typeof DBOS.registerStep = (fn, config) => DBOS.registerStep(fn, config);

/** Id of the running workflow. Throws outside a workflow. */
export function currentWorkflowId(): string {
  const id = DBOS.workflowID;
  if (!id) {
    throw new Error('Not running inside a workflow.');
  }
  return id;
}

export function startWorkflow<Args extends unknown[], Return>(
  target: (...args: Args) => Promise<Return>,
  params?: Parameters<typeof DBOS.startWorkflow>[1],
) {
  return DBOS.startWorkflow(target, params);
}

export const retrieveWorkflow: typeof DBOS.retrieveWorkflow = (id) => DBOS.retrieveWorkflow(id);

export const getWorkflowStatus: typeof DBOS.getWorkflowStatus = (id) => DBOS.getWorkflowStatus(id);

export const send: typeof DBOS.send = (...args) => DBOS.send(...args);

export const recv: typeof DBOS.recv = (...args) => DBOS.recv(...args);

export const setEvent: typeof DBOS.setEvent = (...args) => DBOS.setEvent(...args);

export const getEvent: typeof DBOS.getEvent = (...args) => DBOS.getEvent(...args);
