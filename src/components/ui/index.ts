/**
 * Axiaway UI kit (docs/SPEC.md §6). Import everything from `@/components/ui`.
 * Mount `ToastProvider` and `DialogProvider` once near the root (AppProviders) for the hooks to work.
 */
export { ActionSheetProvider, useActionSheet, type ActionSheetApi, type ActionSheetOption, type ActionSheetOptions } from './action-sheet';
export { Avatar, AvatarStack, initialsOf, type AvatarProps, type AvatarStackProps } from './avatar';
export { Badge, type BadgeProps } from './badge';
export { Banner, type BannerProps } from './banner';
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from './button';
export { Card, cardSurface, type CardProps, type CardVariant } from './card';
export { Chip, type ChipProps } from './chip';
export { ConfirmProvider, useConfirm, type ConfirmFn, type ConfirmOptions } from './confirm-dialog';
export { DialogProvider } from './dialog-provider';
export { Divider, type DividerProps } from './divider';
export { EmptyState, type EmptyStateProps } from './empty-state';
export { ErrorState, errorCodeOf, type ErrorStateProps } from './error-state';
export { FloatingPanel, type FloatingPanelProps } from './floating-panel';
export { Icon, ICON_FONTS, type IconProps, type IconSpec, type IonIconName, type MciIconName } from './icon';
export { IconButton, type IconButtonProps, type IconButtonVariant } from './icon-button';
export { IconTile, ListItem, type IconTileProps, type ListItemProps } from './list-item';
export { PlaceholderScreen, type PlaceholderScreenProps } from './placeholder-screen';
export { PressableScale, type PressableScaleProps } from './pressable-scale';
export { ProgressBar, type ProgressBarProps } from './progress-bar';
export { PromptProvider, usePrompt, type PromptFn, type PromptOptions } from './prompt-sheet';
export { Rating, RatingInput, type RatingInputProps, type RatingProps } from './rating';
export { Screen, type ScreenProps } from './screen';
export { ScreenHeader, type ScreenHeaderProps } from './screen-header';
export { SectionHeader, type SectionHeaderProps } from './section-header';
export { SegmentedControl, type SegmentedControlProps, type SegmentedOption } from './segmented-control';
export { Sheet, type SheetProps } from './sheet';
export { Skeleton, SkeletonList, type SkeletonListProps, type SkeletonProps } from './skeleton';
export { Stepper, type StepperProps } from './stepper';
export { SwitchRow, type SwitchRowProps } from './switch-row';
export { Text, type TextProps } from './text';
export { TextField, type TextFieldProps } from './text-field';
export { ToastProvider, useToast, type ToastApi, type ToastOptions, type ToastProviderProps, type ToastTone } from './toast';
export { toneColors, type Tone, type ToneColors } from './tones';
export { Illustration, type IllustrationName } from '@/components/illustrations/illustration';
