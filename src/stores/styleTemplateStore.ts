'use client';

/**
 * Style Template Store
 * 
 * Zustand store for managing Style Templates. Provides CRUD operations
 * and real-time synchronization with Firestore.
 * 
 * Style Templates are stored in: users/{userId}/styleTemplates/{styleTemplateId}
 * 
 * @see src/types/styleTemplates.ts for type definitions
 * @see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
 */

import { create } from 'zustand';
import { db } from '@/lib/firebase';
import {
    collection,
    onSnapshot,
    doc,
    deleteDoc,
    updateDoc,
    addDoc,
    serverTimestamp,
    query,
    type Timestamp
} from 'firebase/firestore';
import type { StyleTemplate, StyleTemplateConfig } from '@/types/styleTemplates';
import { toast } from '@/hooks/use-toast';

const USERS_COLLECTION_NAME = 'users';
const STYLE_TEMPLATES_SUBCOLLECTION_NAME = 'styleTemplates';

interface StyleTemplateState {
    templates: StyleTemplate[];
    isLoading: boolean;
    error: string | null;
    currentUserId: string | null;
    unsubscribe: (() => void) | null;

    // Actions
    loadTemplates: (userId: string | null) => void;
    getTemplateById: (templateId: string) => StyleTemplate | undefined;
    createTemplate: (name: string, config: StyleTemplateConfig, widgetTypeHint?: string) => Promise<string | null>;
    updateTemplate: (templateId: string, updates: Partial<Omit<StyleTemplate, 'id' | 'createdAt'>>) => Promise<void>;
    deleteTemplate: (templateId: string) => Promise<void>;
}

export const useStyleTemplateStore = create<StyleTemplateState>((set, get) => ({
    templates: [],
    isLoading: true,
    error: null,
    currentUserId: null,
    unsubscribe: null,

    loadTemplates: (userId) => {
        const { unsubscribe, currentUserId, isLoading } = get();

        if (!userId) {
            if (unsubscribe) unsubscribe();
            set({ templates: [], isLoading: false, error: null, currentUserId: null, unsubscribe: null });
            return;
        }

        // If requesting the same user that is already loaded/loading, do nothing
        if (userId === currentUserId && isLoading === false && unsubscribe) {
            return;
        }

        // Unsubscribe from previous if exists
        if (unsubscribe) unsubscribe();

        set({ isLoading: true, error: null, currentUserId: userId });

        const templatesCollectionRef = collection(
            db,
            USERS_COLLECTION_NAME,
            userId,
            STYLE_TEMPLATES_SUBCOLLECTION_NAME
        );
        const q = query(templatesCollectionRef);

        const newUnsubscribe = onSnapshot(
            q,
            (snapshot) => {
                const fetchedTemplates = snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data()
                } as StyleTemplate));
                set({
                    templates: fetchedTemplates.sort((a, b) => a.name.localeCompare(b.name)),
                    isLoading: false,
                    error: null
                });
            },
            (err) => {
                console.error("Error fetching style templates:", err);
                set({
                    templates: [],
                    isLoading: false,
                    error: `Failed to load style templates: ${err.message}`
                });
            }
        );

        set({ unsubscribe: newUnsubscribe });
    },

    getTemplateById: (templateId) => {
        return get().templates.find(t => t.id === templateId);
    },

    createTemplate: async (name, config, widgetTypeHint) => {
        const { currentUserId } = get();
        if (!currentUserId) {
            toast({
                title: "Error",
                description: "You must be logged in to create style templates.",
                variant: "destructive"
            });
            return null;
        }

        const templatesCollectionRef = collection(
            db,
            USERS_COLLECTION_NAME,
            currentUserId,
            STYLE_TEMPLATES_SUBCOLLECTION_NAME
        );

        try {
            const docRef = await addDoc(templatesCollectionRef, {
                name,
                config,
                widgetTypeHint,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            toast({
                title: "Style Template Created",
                description: `"${name}" has been saved.`
            });
            return docRef.id;
        } catch (error) {
            console.error("Error creating style template:", error);
            toast({
                title: "Create Failed",
                description: (error as Error).message,
                variant: "destructive"
            });
            return null;
        }
    },

    updateTemplate: async (templateId, updates) => {
        const { currentUserId } = get();
        if (!currentUserId) {
            toast({
                title: "Error",
                description: "You must be logged in to update style templates.",
                variant: "destructive"
            });
            throw new Error("User not logged in");
        }

        const templateDocRef = doc(
            db,
            USERS_COLLECTION_NAME,
            currentUserId,
            STYLE_TEMPLATES_SUBCOLLECTION_NAME,
            templateId
        );

        try {
            await updateDoc(templateDocRef, {
                ...updates,
                updatedAt: serverTimestamp(),
            });
            toast({
                title: "Style Template Updated",
                description: "Changes have been saved."
            });
        } catch (error) {
            console.error("Error updating style template:", error);
            toast({
                title: "Update Failed",
                description: (error as Error).message,
                variant: "destructive"
            });
            throw error;
        }
    },

    deleteTemplate: async (templateId) => {
        const { currentUserId, templates } = get();
        if (!currentUserId) {
            toast({
                title: "Error",
                description: "You must be logged in to delete style templates.",
                variant: "destructive"
            });
            return;
        }

        const template = templates.find(t => t.id === templateId);
        const templateDocRef = doc(
            db,
            USERS_COLLECTION_NAME,
            currentUserId,
            STYLE_TEMPLATES_SUBCOLLECTION_NAME,
            templateId
        );

        try {
            await deleteDoc(templateDocRef);
            toast({
                title: "Style Template Deleted",
                description: template ? `"${template.name}" has been removed.` : 'Template removed.'
            });
        } catch (error) {
            console.error("Error deleting style template:", error);
            toast({
                title: "Delete Failed",
                description: (error as Error).message,
                variant: "destructive"
            });
        }
    },
}));
