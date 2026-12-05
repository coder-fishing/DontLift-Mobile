import type { BillRepositoryDependencies } from './bill-repository-contract';
import { createBillOverrideOperations } from './bill-overrides';
import { createBillPublicationOperations } from './bill-publication';

export {
  BillRepositoryError,
  type ApplyBillOverridesCommand,
  type BillErrorCode,
  type BillShare,
  type CalculateBillCommand,
  type PublishedBill,
} from './bill-repository-contract';

/** Ghép các thao tác bill thành API ổn định cho những nơi đang dùng repository. */
export function createBillRepository(dependencies: BillRepositoryDependencies) {
  const publication = createBillPublicationOperations(dependencies);
  const overrides = createBillOverrideOperations(dependencies);

  return {
    publish: publication.publish,
    applyOverrides: overrides.applyOverrides,
    readPublished: publication.readPublished,
  };
}
