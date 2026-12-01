import {
  createParameterizedQueryController as createKitParameterizedQueryController,
  type ParameterizedQueryController as KitParameterizedQueryController,
} from "@orahako/academic-kit"
import type { QuerySnapshot } from "@orahako/academic-sdk"
import type { ObservableSource } from "@orahako/sdk"

export type ParameterizedQueryController<P, T> = Omit<
  KitParameterizedQueryController<P, T>,
  "params"
>

export function createParameterizedQueryController<P, T>(
  initialParams: P,
  buildSource: (params: P) => ObservableSource<QuerySnapshot<T>>,
  equals: (left: P, right: P) => boolean = Object.is
): ParameterizedQueryController<P, T> {
  return createKitParameterizedQueryController(initialParams, buildSource, { equals })
}
