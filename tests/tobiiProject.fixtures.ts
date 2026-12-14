/**
 * Synthetic Pro Lab project parts for the Tobii project reader tests: XML
 * files shaped as Pro Lab 26.18 writes them, sensor streams with their
 * index, and the EF Core database schema. No real project data.
 */
import type { RangeSource } from '$lib/media/demux/types'
import { guidBytes } from '$lib/data/ingest/formats/tobiiProject/guid'

export const KEYS = {
  recording: '5a4b3c2d-1e0f-4a1b-9c2d-3e4f5a6b7c8d',
  participant: '1d2e3f40-5162-4738-89ab-cdef01234567',
  external: '6b5c4d3e-2f10-4b2c-8d3e-4f5a6b7c8d9e',
  timeline: '0a0b0c0d-0e0f-4011-8213-141516171819',
  context: '29cd7863-8a48-4cf7-8cb6-ed5be781ef0c',
  clock: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  stimulusA: '7c6d5e4f-3021-4c3d-9e4f-5a6b7c8d9eaf',
  stimulusB: '8d7e6f50-4132-4d4e-8f50-6b7c8d9eafb0',
  mediaA: '9e8f7061-5243-fe5f-a061-7c8d9eafb0c1',
  mediaB: '3e8051a1-0000-4000-8000-000000000001',
  filter: 'f0f1f2f3-f4f5-4f6f-8f8f-9f9fafbfcfdf',
}

export const projectXml = (o: { database?: number; software?: string; type?: string; migration?: string } = {}) => `\ufeff<?xml version="1.0" encoding="utf-8"?>
<ProjectInfo xmlns:i="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://schemas.datacontract.org/2004/07/Tobii.ProjectModel">
  <Author i:nil="true" />
  <CreationDate>2026-01-01T10:00:00</CreationDate>
  <DatabaseVersionNumber>${o.database ?? 6}</DatabaseVersionNumber>
  <Description i:nil="true" />
  <LatestBreakingMigration>${o.migration ?? '8C48EACF-E220-44B2-AD36-44EE016149A2'}</LatestBreakingMigration>
  <Name>Shelf study</Name>
  <ProjectId>af908172-6354-4f60-b172-8d9eafb0c1d2</ProjectId>
  <Properties xmlns:d2p1="http://schemas.microsoft.com/2003/10/Serialization/Arrays">
    <d2p1:KeyValueOfstringstring><d2p1:Key>ProjectType</d2p1:Key><d2p1:Value>${o.type ?? 'ScreenBased'}</d2p1:Value></d2p1:KeyValueOfstringstring>
    <d2p1:KeyValueOfstringstring><d2p1:Key>CreationMethod</d2p1:Key><d2p1:Value>Manual</d2p1:Value></d2p1:KeyValueOfstringstring>
    <d2p1:KeyValueOfstringstring><d2p1:Key>CreatedInVersion</d2p1:Key><d2p1:Value>26.18.3334</d2p1:Value></d2p1:KeyValueOfstringstring>
    <d2p1:KeyValueOfstringstring><d2p1:Key>LastSavedInVersion</d2p1:Key><d2p1:Value>${o.software ?? '26.18.3334'}</d2p1:Value></d2p1:KeyValueOfstringstring>
  </Properties>
  <Version>B0A19283-7465-4071-8283-9EAFB0C1D2E3</Version>
</ProjectInfo>`

const property = (name: string, typeName: string, xsiType: string, value: string) =>
  `<PropertyData><AllowNull>false</AllowNull><DataValue i:type="d4p1:${xsiType}" xmlns:d4p1="http://www.w3.org/2001/XMLSchema">${value}</DataValue><Name>${name}</Name><TypeName>${typeName}</TypeName></PropertyData>`

const sensor = (logical: string, clock = KEYS.clock, properties = '') =>
  `<RecordingSensor><DataType>Tobii.Studio.${logical}Data</DataType><FileName>LTxLWg8eG0qcLT5PWmt8jQ\\${logical}.data</FileName><IndexFileName>LTxLWg8eG0qcLT5PWmt8jQ\\${logical}.index</IndexFileName><LogicalName>${logical}</LogicalName><PhysicalName>TPSP1-0101</PhysicalName><Properties><PropertyList>${properties}</PropertyList></Properties><TimeSource><Description>High resolution system clock. Frequency: 10000000</Description><Epoch>2026-01-01T00:00:00</Epoch><EpochPrecision>PT5M</EpochPrecision><Id>${clock}</Id><IsAbsolute>true</IsAbsolute></TimeSource></RecordingSensor>`

export const recXml = (o: { eyetrackerClock?: string; faulted?: string; latencyType?: string; withoutEyetracker?: boolean; samples?: number; presented?: boolean } = {}) => `\ufeff<?xml version="1.0" encoding="utf-8"?>
<RecordingBrief xmlns:i="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://schemas.datacontract.org/2004/07/Tobii.Studio.Recording.Transport">
  <ExternalRecordingId>${KEYS.external}</ExternalRecordingId>
  <Info>[01.01.2026 - 10:00]</Info>
  <Key>${KEYS.recording}</Key>
  <Media />
  <ParticipantId>${KEYS.participant}</ParticipantId>
  <Properties><PropertyList>
    ${property('RecordingSoftwareVersion', 'String', 'string', '26.18.3334')}
    ${property('DisplayFrequency', 'Int32', 'int', '60')}
    ${property('RecordingType', 'String', 'string', 'TimelineRecording')}
    ${property('PresentationLatency', o.latencyType ?? 'Int64', 'long', '10000')}
    ${property('TimelineId', 'Guid', 'guid', KEYS.timeline.toUpperCase())}
    ${property('TimelineName', 'String', 'string', 'Timeline 1')}
    ${property('DisplayNativeResolution', 'Size', 'Size', '<Height>1080</Height><Width>1920</Width>')}
    ${property('PercentageGaze', 'Double', 'double', '87.5')}
    ${property('ValidGazeSamples', 'Int32', 'int', String((o.samples ?? 8) - 1))}
    ${property('GazeSamples', 'Int32', 'int', String(o.samples ?? 8))}
    ${property('RecordingDuration', 'Duration', 'Duration', '<Microseconds>2666</Microseconds>')}
    ${property('RecordingFaulted', 'Boolean', 'boolean', o.faulted ?? 'false')}
    ${property('CalibrationPlane', 'CalibrationPlaneTransport', 'CalibrationPlaneTransport', '<LowerLeft><X>-264</X><Y>10.8065</Y><Z>3.93323</Z></LowerLeft><UpperLeft><X>-264</X><Y>289.895</Y><Z>105.513</Z></UpperLeft><UpperRight><X>264</X><Y>289.895</Y><Z>105.513</Z></UpperRight>')}
    ${property('ScreenSize', 'Size', 'Size', '<Height>296.9997253417969</Height><Width>528</Width>')}
  </PropertyList></Properties>
  <RecordingDimensions><Height>1080</Height><Width>1920</Width></RecordingDimensions>
  <RecordingName>Recording 1</RecordingName>
  <Segments />
  <Sensors>
    ${sensor('Recorder')}
    ${
      o.withoutEyetracker
        ? ''
        : sensor(
            'Eyetracker',
            o.eyetrackerClock,
            property('Model', 'String', 'string', 'Tobii Pro Spectrum') +
              property('GazeSamplingFrequency', 'String', 'string', '300') +
              property('SamplingInterval', 'Duration', 'Duration', '<Microseconds>3333</Microseconds>')
          )
    }
    ${o.presented ? sensor('ElementPresentation') + sensor('Composite') : ''}
    ${sensor('Keyboard', '00000000-0000-4000-8000-000000000000')}
  </Sensors>
  <StartDateTimeUtcInTicks>639000000000000000</StartDateTimeUtcInTicks>
  <TimeSource><Description>High resolution system clock. Frequency: 10000000</Description><Epoch>2026-01-01T00:00:00</Epoch><EpochPrecision>PT5M</EpochPrecision><Id>${KEYS.clock}</Id><IsAbsolute>true</IsAbsolute></TimeSource>
</RecordingBrief>`

const NS = 'xmlns:i="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://schemas.datacontract.org/2004/07/Tobii.ApplicationFoundation"'

export const stimulusXml = (o: { type?: string; stretch?: string; start?: number; media?: boolean; key?: string; name?: string } = {}) => `<?xml version="1.0" encoding="utf-8"?>
<StimulusTransportBase ${NS}>
  <Key>${o.key ?? KEYS.stimulusA}</Key>
  <Value i:type="${o.type ?? 'VisualStimulusTransport'}">
    <Channel>CompositeChannel</Channel>
    <Id>0f0e0d0c-0b0a-4908-8706-050403020100</Id>
    <Name>${o.name ?? 'Shelf &amp; aisle'}</Name>
    ${o.media === false ? '' : `<MediaId>${KEYS.mediaA}</MediaId><StartPosition>${o.start ?? 0}</StartPosition>`}
    <BackgroundColor><A>255</A><B>211</B><G>211</G><R>211</R></BackgroundColor>
    ${o.media === false ? '<Markup>&lt;Text&gt;</Markup>' : `<HorizontalAlignment>Center</HorizontalAlignment><IsMouseCursorVisible>false</IsMouseCursorVisible><Stretch>${o.stretch ?? 'FitToScreen'}</Stretch><VerticalAlignment>Center</VerticalAlignment>`}
  </Value>
</StimulusTransportBase>`

export const timelineXml = () => `<?xml version="1.0" encoding="utf-8"?>
<TimelineTransport ${NS}>
  <Contexts><ContextTransport><Id>${KEYS.context}</Id><Iteration>0</Iteration><ParentId i:nil="true" /><Source>11111111-2222-4333-8444-555555555555</Source></ContextTransport></Contexts>
  <Id>99999999-8888-4777-8666-555555555555</Id>
  <Key>${KEYS.timeline}</Key>
  <Name>Timeline 1</Name>
  <Properties />
  <Stimuli xmlns:d2p1="http://schemas.microsoft.com/2003/10/Serialization/Arrays"><d2p1:guid>${KEYS.stimulusA}</d2p1:guid><d2p1:guid>${KEYS.stimulusB}</d2p1:guid></Stimuli>
</TimelineTransport>`

export const participantXml = () => `<?xml version="1.0" encoding="utf-8"?>
<ParticipantTransport ${NS}><Key>${KEYS.participant}</Key><Name>P01</Name><Properties><Age>secret</Age></Properties></ParticipantTransport>`

export const mediaXml = (o: { type?: string; ready?: boolean; width?: number; height?: number } = {}) => `<?xml version="1.0" encoding="utf-8"?>
<FileDescriptor ${NS}>
  <Key>${KEYS.mediaA}</Key>
  <OriginalFileName>shelf.png</OriginalFileName>
  <TargetFileSize>1234</TargetFileSize>
  <OriginalFileHash>AAAAAAAAAAAAAAAAAAAAAA==</OriginalFileHash>
  <OriginalFilePath>C:\\Users\\someone\\shelf.png</OriginalFilePath>
  <PropertyBag><Property><Key>IsOriginal</Key><Value>True</Value></Property></PropertyBag>
  <IsReady>${o.ready ?? true}</IsReady>
  <Dimensions><Height>${o.height ?? 1080}</Height><Width>${o.width ?? 1920}</Width></Dimensions>
  <Duration xmlns:d2p1="http://schemas.datacontract.org/2004/07/Tobii.ApplicationFoundation.Time"><d2p1:Microseconds>${o.type === 'Video' ? 20043000 : 0}</d2p1:Microseconds></Duration>
  <Type>${o.type ?? 'Image'}</Type>
  <TargetFileName>shelf_1.png</TargetFileName>
</FileDescriptor>`

// ── Streams ──

/** A byte source over `bytes` that counts what it reads. */
export function counted(bytes: Uint8Array): RangeSource & { bytesRead: number } {
  const source = {
    size: bytes.length,
    bytesRead: 0,
    read: async (offset: number, length: number) => {
      source.bytesRead += length
      return bytes.slice(offset, offset + length)
    },
  }
  return source
}

/** A stream of `n` records of `size` bytes, each with `tag` and time `time(r)`, the rest filled by `fill`. */
export function stream(n: number, size: number, tag: number, time: (r: number) => number, fill: (view: DataView, at: number, r: number) => void = () => {}): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(n * size)
  const view = new DataView(bytes.buffer)
  for (let r = 0; r < n; r++) {
    view.setUint32(r * size, tag, true)
    view.setBigInt64(r * size + 4, BigInt(time(r)), true)
    fill(view, r * size, r)
  }
  return bytes
}

/** The index Pro Lab writes beside a stream: an entry for every 1000th record. */
export function indexOf(data: Uint8Array, size: number): Uint8Array {
  const n = data.length / size
  const entries = Math.ceil(n / 1000)
  const bytes = new Uint8Array(entries * 32)
  const view = new DataView(bytes.buffer)
  const dataView = new DataView(data.buffer, data.byteOffset, data.byteLength)
  for (let i = 0; i < entries; i++) {
    const r = i * 1000
    const time = dataView.getBigInt64(r * size + 4, true)
    view.setUint32(i * 32, 1, true)
    view.setBigInt64(i * 32 + 4, time, true)
    view.setBigInt64(i * 32 + 12, time, true)
    view.setBigInt64(i * 32 + 20, BigInt(r * size), true)
    view.setUint32(i * 32 + 28, r, true)
  }
  return bytes
}

export const guidInto = (bytes: Uint8Array, at: number, id: string) => bytes.set(guidBytes(id), at)

/** Presentation records: time, shown, stimulus. */
export const presentationData = (records: [number, boolean, string][]) =>
  stream(
    records.length,
    48,
    1,
    r => records[r][0],
    (v, at, r) => {
      v.setUint32(at + 12, records[r][1] ? 0 : 1, true)
      const bytes = new Uint8Array(v.buffer)
      guidInto(bytes, at + 16, records[r][2])
      guidInto(bytes, at + 32, KEYS.context)
    }
  )

/** Composite frames: begin time, stimulus, frame, presentation time; each as a begin and an end record 300 µs apart. */
export const compositeData = (frames: [number, string, number, number][]) =>
  stream(
    frames.length * 2,
    189,
    6,
    r => frames[r >> 1][0] + (r & 1) * 300,
    (v, at, r) => {
      const [, stimulus, frame, presented] = frames[r >> 1]
      v.setUint32(at + 12, r & 1 ? 0 : 1, true)
      new Uint8Array(v.buffer).set(new TextEncoder().encode(['', stimulus, KEYS.mediaA].join('$')), at + 16)
      v.setUint32(at + 109, frame, true)
      v.setBigInt64(at + 129, BigInt(presented), true)
    }
  )

// ── Database ──

/** The tables of AnalysisData.db the reader touches, as Pro Lab 26.18's EF Core migrations create them. */
export const PROLAB_SCHEMA = `
CREATE TABLE "__EFMigrationsHistory" ("MigrationId" TEXT NOT NULL CONSTRAINT "PK___EFMigrationsHistory" PRIMARY KEY, "ProductVersion" TEXT NOT NULL);
CREATE TABLE "Media" ("Id" TEXT NOT NULL CONSTRAINT "PK_Media" PRIMARY KEY, "ExternalMediaId" TEXT NULL, "Name" TEXT NULL, "MediaKey" TEXT NOT NULL, "Height" REAL NOT NULL, "Width" REAL NOT NULL);
CREATE TABLE "RecordingMetadata" ("Id" TEXT NOT NULL CONSTRAINT "PK_RecordingMetadata" PRIMARY KEY, "AnalysisName" TEXT NULL, "Width" REAL NOT NULL, "Height" REAL NOT NULL, "DurationMicroseconds" INTEGER NOT NULL, "Info" TEXT NULL, "OriginalName" TEXT NULL, "ParticipantKey" TEXT NOT NULL, "RecordingBriefKey" TEXT NOT NULL, "ExternalRecordingId" TEXT NULL, "GazeSamples" INTEGER NOT NULL, "ValidGazeSamples" INTEGER NOT NULL, "IsBroken" INTEGER NOT NULL, "StartDateUtc" TEXT NOT NULL, "PresentationLatencyMicroseconds" INTEGER NOT NULL);
CREATE TABLE "ImageMedia" ("Id" TEXT NOT NULL CONSTRAINT "PK_ImageMedia" PRIMARY KEY, "RecordingMetadata_Id" TEXT NULL, CONSTRAINT "FK_ImageMedia_Media_Id" FOREIGN KEY ("Id") REFERENCES "Media" ("Id") ON DELETE CASCADE);
CREATE TABLE "VideoMedia" ("Id" TEXT NOT NULL CONSTRAINT "PK_VideoMedia" PRIMARY KEY, "DurationMicroseconds" INTEGER NOT NULL, "RecordingMetadata_Id" TEXT NULL, CONSTRAINT "FK_VideoMedia_Media_Id" FOREIGN KEY ("Id") REFERENCES "Media" ("Id") ON DELETE CASCADE);
CREATE TABLE "Aoi" ("Id" TEXT NOT NULL CONSTRAINT "PK_Aoi" PRIMARY KEY, "Name" TEXT NULL, "KeyFrameData" TEXT NULL, "Color" INTEGER NOT NULL, "Media_Id" TEXT NOT NULL, CONSTRAINT "FK_Aoi_Media_Media_Id" FOREIGN KEY ("Media_Id") REFERENCES "Media" ("Id") ON DELETE CASCADE);
CREATE TABLE "TextAoi" ("Id" TEXT NOT NULL CONSTRAINT "PK_TextAoi" PRIMARY KEY, "TextMetadataKey" TEXT NOT NULL, "Content" TEXT NULL, "Type" INTEGER NOT NULL, "Order" INTEGER NOT NULL, "IsLogical" INTEGER NOT NULL, "ParentId" TEXT NULL);
CREATE TABLE "StoredSetting" ("Id" TEXT NOT NULL CONSTRAINT "PK_StoredSetting" PRIMARY KEY, "Name" TEXT NULL, "Value" TEXT NULL);
INSERT INTO "__EFMigrationsHistory" VALUES ('20220310132449_InitialMigration', '8.0.30'), ('20220310192932_AddImageMediaToRecordingMetadataReference', '8.0.30'), ('20220311105223_ApplyCascadeDeleteForWebReferences', '8.0.30'), ('20220524103038_AddTrackMetadata', '8.0.30');
`

/** The settings Pro Lab stores for its built-in Tobii I-VT (Fixation) filter, selected. */
export const IVT_SETTINGS: Record<string, string> = {
  Name: 'Tobii I-VT (Fixation)',
  Type: 'Ivt',
  SelectedEyeSelection: 'Average',
  IsGapFillInEnabled: 'False',
  GapFillInMilliseconds: '75',
  SelectedFilterNoiseReductionType: 'MovingMedian',
  WindowSizeInSamples: '3',
  AllowSmallerWindowNearEndpoints: 'True',
  WindowLengthInMilliseconds: '20',
  Threshold: '30',
  IsMergeAdjacentFixationsEnabled: 'True',
  MaxTimeBetweenFixations: '75',
  MaxAngleBetweenFixations: '0.5',
  IsDiscardShortFixationsEnabled: 'True',
  MinimumFixationDuration: '60',
  IsReclassifyAsSaccadeEnabled: 'False',
  UseSnapshotBasedGazeDirection: 'False',
  IsLocked: 'True',
}
