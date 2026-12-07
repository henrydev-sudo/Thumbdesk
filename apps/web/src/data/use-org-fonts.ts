import { fontFacts, fontLabel, isOrgFontRef, TEXT_FONTS, type FontFacts, type OrgFont } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { keys } from './keys';

/** The organisation's uploaded fonts (docs/12 #3), for every font picker, the renderers and the warnings. */
export function useOrgFonts() {
  return useQuery({ queryKey: keys.orgFonts, queryFn: () => api.get<OrgFont[]>('/org-fonts'), staleTime: 60_000 });
}

/** Uploads a TTF or OTF file; the API reads and checks it. */
export function useUploadOrgFont() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadBinary<OrgFont>('/org-fonts', new Blob([file], { type: 'application/octet-stream' })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.orgFonts }),
  });
}

/** Takes a font out of the list (the owner only). Designs that use it keep it. */
export function useRemoveOrgFont() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/org-fonts/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.orgFonts }),
  });
}

export type FontChoice = { value: string; label: string; isUploaded: boolean };

/**
 * What a font picker offers: the bundled fonts, then the organisation's. A font the layer
 * already uses but is no longer in the list (a removed upload) stays as the current choice.
 */
export function fontChoices(orgFonts: readonly OrgFont[], current?: string): FontChoice[] {
  const choices: FontChoice[] = [
    ...TEXT_FONTS.map((f) => ({ value: f, label: f, isUploaded: false })),
    ...orgFonts.map((f) => ({ value: f.ref, label: f.family, isUploaded: true })),
  ];
  if (current && !choices.some((c) => c.value === current)) choices.push({ value: current, label: isOrgFontRef(current) ? fontLabel(current, orgFonts) : current, isUploaded: isOrgFontRef(current) });
  return choices;
}

/** The facts of a font for the accent warning, or null when the app does not know it. */
export function useFontFacts(fontFamily: string): FontFacts | null {
  const orgFonts = useOrgFonts().data ?? [];
  return fontFacts(fontFamily, orgFonts);
}
