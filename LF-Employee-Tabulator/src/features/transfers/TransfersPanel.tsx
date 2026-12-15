import { useState } from 'react'
import type { FormEvent } from 'react'
import { createOperationId } from '../../lib/operationId'
import {
  assignTransferWorkerToSlot,
  createTransferGroup,
  MAX_TRANSFER_WORKERS_PER_GROUP,
} from './model'
import type { TransferGroup, TransferType, TransferWorker } from './model'

type TransfersPanelProps = {
  groups: TransferGroup[]
  workers: TransferWorker[]
  ready: boolean
  onGroupsChange: (groups: TransferGroup[]) => void
}

function workerLabel(worker: TransferWorker): string {
  const details = [worker.workProgram, worker.worksite, worker.role]
    .filter(Boolean)
    .join(' | ')
  return `${worker.fullName} (#${worker.employeeNumber})${details ? ` - ${details}` : ''}`
}

export function TransfersPanel({
  groups,
  workers,
  ready,
  onGroupsChange,
}: TransfersPanelProps) {
  const [transferType, setTransferType] = useState<TransferType>('Spring')
  const [businessName, setBusinessName] = useState('')
  const [count, setCount] = useState('1')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [error, setError] = useState('')

  const assignedEmployeeNumbers = new Set(
    groups.flatMap((group) => group.workerNumbers.filter(Boolean)),
  )
  const assignedCount = assignedEmployeeNumbers.size

  function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsedCount = Number(count)
    if (
      !businessName.trim() ||
      !Number.isInteger(parsedCount) ||
      parsedCount < 1 ||
      parsedCount > MAX_TRANSFER_WORKERS_PER_GROUP ||
      !startDate ||
      (transferType === 'Spring' && !endDate)
    ) {
      setError('Enter a business, a slot count from 1 to 100, a start date, and an end date for Spring transfers.')
      return
    }
    if (transferType === 'Spring' && endDate < startDate) {
      setError('A Spring transfer end date cannot be before its start date.')
      return
    }

    onGroupsChange([
      ...groups,
      createTransferGroup({
        id: createOperationId(),
        transferType,
        businessName: businessName.trim(),
        count: parsedCount,
        startDate,
        endDate: transferType === 'Spring' ? endDate : '',
      }),
    ])
    setBusinessName('')
    setCount('1')
    setStartDate('')
    setEndDate('')
    setError('')
  }

  function assignWorker(
    groupId: string,
    slotIndex: number,
    employeeNumber: string,
  ) {
    const updatedGroups = assignTransferWorkerToSlot(
      groups,
      groupId,
      slotIndex,
      employeeNumber,
    )
    if (!updatedGroups) {
      setError('That worker is already assigned to another transfer slot.')
      return
    }
    setError('')
    onGroupsChange(updatedGroups)
  }

  return (
    <div
      className="transfers-panel"
      id="transfers-panel"
      role="tabpanel"
      aria-labelledby="transfers-tab"
      tabIndex={0}
    >
      <header className="table-toolbar">
        <div className="table-title">
          <span className="section-index">03</span>
          <h2>Transfer groups</h2>
          <span className="count-chip">{groups.length} groups</span>
        </div>
        <span className="transfer-assignment-count">
          {assignedCount} of {workers.length} eligible workers assigned
        </span>
      </header>

      <div className="transfers-content">
        <div className="transfer-intro">
          <p>
            Create Spring groups for workers expected back on an end date, or
            Season End groups for workers leaving our responsibility.
          </p>
          <p className="transfer-draft-notice">
            These are in-memory drafts only. They do not change Request status
            or enter Save for Review; saving and loading will be added later.
          </p>
        </div>
        {workers.length === 0 && (
          <p className="transfer-empty">
            No currently Arrived SAWP workers with an eligible Work Program are available.
          </p>
        )}

        <form className="transfer-create-form" onSubmit={createGroup}>
          <div className="transfer-type-field">
            <span>Transfer type</span>
            <div className="transfer-type-toggle" role="group" aria-label="Transfer type">
              {(['Spring', 'Season End'] as const).map((type) => (
                <button
                  className={`button button-outline${transferType === type ? ' is-selected' : ''}`}
                  type="button"
                  key={type}
                  aria-pressed={transferType === type}
                  onClick={() => {
                    setTransferType(type)
                    if (type === 'Season End') setEndDate('')
                    setError('')
                  }}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>
          <label>
            Transferring business
            <input
              type="text"
              value={businessName}
              onChange={(event) => setBusinessName(event.currentTarget.value)}
              maxLength={200}
              required
            />
          </label>
          <label>
            Worker slots (1-{MAX_TRANSFER_WORKERS_PER_GROUP})
            <input
              type="number"
              value={count}
              onChange={(event) => setCount(event.currentTarget.value)}
              min={1}
              max={MAX_TRANSFER_WORKERS_PER_GROUP}
              step={1}
              required
            />
          </label>
          <label>
            Start date
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.currentTarget.value)}
              required
            />
          </label>
          {transferType === 'Spring' && (
            <label>
              Expected return date
              <input
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.currentTarget.value)}
                min={startDate || undefined}
                required
              />
            </label>
          )}
          <button className="button button-primary" type="submit" disabled={!ready}>
            Create group
          </button>
        </form>

        {error && <p className="form-error" role="alert">{error}</p>}

        {groups.length === 0 ? (
          <p className="transfer-empty">No transfer groups created yet.</p>
        ) : (
          <div className="transfer-group-list">
            {groups.map((group) => {
              const filledCount = group.workerNumbers.filter(Boolean).length
              return (
                <article className="transfer-group-card" key={group.id}>
                  <header className="transfer-group-heading">
                    <div>
                      <h3>{group.businessName}</h3>
                      <p>
                        {group.transferType} | {group.transferType === 'Spring'
                          ? `Returning | ${group.startDate} to ${group.endDate}`
                          : `Non-Returning | Starts ${group.startDate}`}
                      </p>
                    </div>
                    <div className="transfer-group-actions">
                      <span className="count-chip">
                        {filledCount} / {group.count} assigned
                      </span>
                      <button
                        className="remove-worker"
                        type="button"
                        onClick={() => onGroupsChange(
                          groups.filter((candidate) => candidate.id !== group.id),
                        )}
                        aria-label={`Remove transfer group for ${group.businessName}`}
                      >
                        Remove
                      </button>
                    </div>
                  </header>
                  <div className="transfer-slot-grid">
                    {group.workerNumbers.map((employeeNumber, slotIndex) => {
                      const availableWorkers = workers.filter((worker) =>
                        !assignedEmployeeNumbers.has(worker.employeeNumber) ||
                        worker.employeeNumber === employeeNumber,
                      )
                      return (
                        <label className="transfer-slot" key={`${group.id}-${slotIndex}`}>
                          <span>Worker slot {slotIndex + 1}</span>
                          <select
                            value={employeeNumber}
                            onChange={(event) => assignWorker(
                              group.id,
                              slotIndex,
                              event.currentTarget.value,
                            )}
                          >
                            <option value="">Unassigned</option>
                            {availableWorkers.map((worker) => (
                              <option
                                key={worker.employeeNumber}
                                value={worker.employeeNumber}
                              >
                                {workerLabel(worker)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )
                    })}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
