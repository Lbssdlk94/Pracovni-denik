"""Validate a decoded Apple provisioning profile; emit no certificate/token secrets."""
import datetime
import pathlib
import plistlib
import re
import sys


def configuration(profile, topic='cz.pracovnidenik.app', require_push=True):
    entitlements = profile.get('Entitlements', {})
    team = profile.get('TeamIdentifier', [''])[0]
    if not re.fullmatch(r'[A-Z0-9]{10}', team):
        raise ValueError('Provisioning profile has no valid Apple Team ID')
    if entitlements.get('application-identifier') != team + '.' + topic:
        raise ValueError('Provisioning profile must explicitly belong to cz.pracovnidenik.app')
    mode = entitlements.get('aps-environment')
    if require_push and mode not in ('development', 'production'):
        raise ValueError('Provisioning profile does not enable Push Notifications')
    if not require_push and mode is None:
        mode = 'development' if entitlements.get('get-task-allow') else 'production'
    expires = profile.get('ExpirationDate')
    if not expires or expires.replace(tzinfo=datetime.timezone.utc) <= datetime.datetime.now(datetime.timezone.utc):
        raise ValueError('Provisioning profile expired')
    uuid = profile.get('UUID', '')
    if not re.fullmatch(r'[A-Fa-f0-9-]{36}', uuid):
        raise ValueError('Provisioning profile UUID is invalid')
    method = 'debugging' if entitlements.get('get-task-allow') else 'release-testing' if profile.get('ProvisionedDevices') else 'app-store-connect'
    if method == 'debugging' and mode != 'development' or method != 'debugging' and mode != 'production':
        raise ValueError('Provisioning profile push environment does not match its distribution type')
    return team, uuid, mode, method


if __name__ == '__main__':
    profile = plistlib.loads(pathlib.Path(sys.argv[1]).read_bytes())
    team, uuid, mode, method = configuration(profile)
    if len(sys.argv) not in (5, 6):
        raise ValueError('Both iPhone and Apple Watch provisioning profiles are required')
    watch_profile = plistlib.loads(pathlib.Path(sys.argv[4]).read_bytes())
    watch_team, watch_uuid, watch_mode, watch_method = configuration(watch_profile, 'cz.pracovnidenik.app.watchapp', False)
    if (watch_team,watch_mode,watch_method) != (team,mode,method):
        raise ValueError('Watch and iPhone profiles must use the same Apple team and distribution type')
    profiles = {'cz.pracovnidenik.app': uuid, 'cz.pracovnidenik.app.watchapp': watch_uuid}
    widget_uuid = ''
    if len(sys.argv) == 6:
        widget = plistlib.loads(pathlib.Path(sys.argv[5]).read_bytes())
        widget_team, widget_uuid, widget_mode, widget_method = configuration(widget, 'cz.pracovnidenik.app.widget', False)
        if (widget_team, widget_mode, widget_method) != (team, mode, method):
            raise ValueError('Widget profile must match iPhone team and distribution')
        group = 'group.cz.pracovnidenik.app.widget'
        for item in (profile, widget):
            if group not in item.get('Entitlements', {}).get('com.apple.security.application-groups', []):
                raise ValueError('iPhone and widget profiles must authorize the diary App Group')
        profiles['cz.pracovnidenik.app.widget'] = widget_uuid
    output = pathlib.Path(sys.argv[2])
    output.write_bytes(plistlib.dumps({'method': method, 'destination': 'export', 'teamID': team, 'signingStyle': 'manual', 'provisioningProfiles': profiles}))
    with pathlib.Path(sys.argv[3]).open('a') as env:
        env.write(f'APPLE_TEAM_ID={team}\nAPPLE_PROFILE_UUID={uuid}\nSIGNED_APNS_ENVIRONMENT={mode}\nWATCH_PROFILE_UUID={watch_uuid}\n')
        if widget_uuid:
            env.write(f'WIDGET_PROFILE_UUID={widget_uuid}\n')
    print('Provisioning profile validated for diary bundle and APNs environment')
