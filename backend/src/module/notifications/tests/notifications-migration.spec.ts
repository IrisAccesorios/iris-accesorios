import { QueryRunner } from 'typeorm';
import { InitialSchema1790873923138 } from '../../../database/migrations/1790873923138-InitialSchema';

describe('Notifications Migration Up/Down Rollback Spec', () => {
  let migration: InitialSchema1790873923138;
  let mockQueryRunner: jest.Mocked<Partial<QueryRunner>>;
  let executedQueries: string[];

  beforeEach(() => {
    migration = new InitialSchema1790873923138();
    executedQueries = [];

    mockQueryRunner = {
      query: jest.fn(async (sql: string) => {
        executedQueries.push(sql);
        return [];
      }) as any,
    };
  });

  it('Subtask 14: should execute UP migration, creating notifications table and indexes cleanly', async () => {
    await migration.up(mockQueryRunner as unknown as QueryRunner);

    expect(mockQueryRunner.query).toHaveBeenCalled();
    const joinedQueries = executedQueries.join('\n');
    expect(joinedQueries).toContain('CREATE TABLE');
    expect(joinedQueries).toContain('notifications');
    expect(joinedQueries).toContain('IDX_notifications_user_created');
  });

  it('Subtask 14: should execute DOWN migration (controlled rollback) and remove table cleanly', async () => {
    await migration.down(mockQueryRunner as unknown as QueryRunner);

    expect(mockQueryRunner.query).toHaveBeenCalled();
    const joinedQueries = executedQueries.join('\n');
    expect(joinedQueries).toContain('DROP TABLE');
    expect(joinedQueries).toContain('notifications');
  });

  it('Subtask 14: should execute UP -> DOWN -> UP cycle without errors', async () => {
    await migration.up(mockQueryRunner as unknown as QueryRunner);
    await migration.down(mockQueryRunner as unknown as QueryRunner);
    await migration.up(mockQueryRunner as unknown as QueryRunner);

    expect(executedQueries.length).toBeGreaterThan(0);
  });
});
