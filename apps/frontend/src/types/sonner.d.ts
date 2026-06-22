declare module 'sonner' {
  import { ComponentType, ReactNode } from 'react';
  
  export interface ToasterProps {
    position?: 'top-left' | 'top-right' | 'top-center' | 'bottom-left' | 'bottom-right' | 'bottom-center';
    toastOptions?: any;
    richColors?: boolean;
    closeButton?: boolean;
    expand?: boolean;
    visibleToasts?: number;
    offset?: string | number;
    dir?: 'ltr' | 'rtl' | 'auto';
    theme?: 'light' | 'dark' | 'system';
    className?: string;
    style?: React.CSSProperties;
  }

  export const Toaster: ComponentType<ToasterProps>;
  export function toast(message: string | ReactNode, data?: any): string | number;
  export const toast: {
    (message: string | ReactNode, data?: any): string | number;
    success: (message: string | ReactNode, data?: any) => string | number;
    error: (message: string | ReactNode, data?: any) => string | number;
    info: (message: string | ReactNode, data?: any) => string | number;
    warning: (message: string | ReactNode, data?: any) => string | number;
    loading: (message: string | ReactNode, data?: any) => string | number;
    promise: <T,>(
      promise: Promise<T>,
      messages: {
        loading: string | ReactNode;
        success: string | ReactNode | ((data: T) => string | ReactNode);
        error: string | ReactNode | ((error: any) => string | ReactNode);
      },
      options?: any
    ) => Promise<T>;
    custom: (jsx: ReactNode, options?: any) => string | number;
    dismiss: (toastId?: string | number) => void;
    message: (message: string | ReactNode, data?: any) => string | number;
  };
}

