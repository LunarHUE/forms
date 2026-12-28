import { FormProvider, handleSubmit, useForm } from "@lunarhue/forms-react";
import { accountSettings } from "./form.js";
import { NotificationsSection, ProfilePreview, ProfileSection } from "./sections.js";

export function Example() {
  const form = useForm(accountSettings);
  return (
    <FormProvider form={form}>
      <form aria-label="Account settings" noValidate onSubmit={handleSubmit(form)}>
        <ProfileSection />
        <ProfilePreview />
        <NotificationsSection />
        <form.SaveBar />
      </form>
    </FormProvider>
  );
}
