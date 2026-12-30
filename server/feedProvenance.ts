import type { RawFeedItem } from "./feedConnectors.ts";
import { processRawSignal } from "./signalEngine.ts";
import type { SignalRecord } from "./types.ts";

export function processFeedSignal(item: RawFeedItem, feedId: string): SignalRecord {
  const signal = processRawSignal(item);
  return {
    ...signal,
    publication_date: item.publication_date,
    metadata: {
      ...signal.metadata,
      feed_id: feedId,
      collection_method: "feed_connector",
    },
  };
}
